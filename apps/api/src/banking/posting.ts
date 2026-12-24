import { createHash } from 'node:crypto';
import {
  INTERNAL_BANK_CODE,
  MAX_TRANSACTION_PAISE,
  type BankCode,
  type PaymentWarningAnswer,
  type TransactionReceipt,
  type TransferPurpose,
} from '@cleartrail/core';
import { sql, type Selectable } from 'kysely';
import { writeAudit, type AuditEvent } from '../audit/audit';
import type { Db, DbTransaction, PostingResponse, TransactionsTable } from '../db/database';
import { AppError } from '../http/errors';

interface TransferRequest {
  sourceAccountId: string;
  targetAccountId?: string | undefined;
  beneficiaryId?: string | undefined;
  amountPaise: number;
  purposeCode: TransferPurpose;
  /** The warning that the customer saw before this payment, and what they answered. */
  warning?: { id: string; answer: PaymentWarningAnswer } | undefined;
}

interface CashRequest {
  accountId: string;
  kind: 'DEPOSIT' | 'WITHDRAWAL';
  amountPaise: number;
  reference: string;
}

export type PostingRequest =
  { kind: 'transfer'; body: TransferRequest } | { kind: 'cash'; body: CashRequest };

interface PostingContext {
  userId: string;
  key: string;
  requestId: string;
}

const accountColumns = ['id', 'customer_id'] as const;
interface PostingAccounts {
  source: { id: string; customer_id: string | null };
  target: { id: string; customer_id: string | null };
  type: Selectable<TransactionsTable>['type'];
  channel: 'ONLINE' | 'CASH';
  receiptAccountId: string;
  reference?: string;
  purposeCode?: TransferPurpose;
  beneficiaryName?: string;
  external?: { bankCode: BankCode; accountNumber: string };
}

interface Posting extends Omit<PostingAccounts, 'channel' | 'receiptAccountId'> {
  channel: Selectable<TransactionsTable>['channel'];
  source: PostingAccounts['source'] & { balance_paise: number };
  target: PostingAccounts['target'] & { balance_paise: number };
  amountPaise: number;
  initiatedBy: string;
  /** The customers whose own activity this is. The rules check it for each of them. */
  customerIds: string[];
  refundOf?: string;
}

const accountNotFound = () => new AppError(404, 'NOT_FOUND', 'Account not found.');
const paymentNotCompleted = () =>
  new AppError(422, 'PAYMENT_NOT_COMPLETED', 'The payment could not be completed.');
const accountClosed = () => new AppError(422, 'ACCOUNT_CLOSED', 'The account is closed.');
const accountRestricted = () =>
  new AppError(422, 'RESTRICTED', 'The account is restricted. Contact the bank.');

export async function resolveAccounts(
  trx: DbTransaction,
  request: PostingRequest,
  userId: string,
): Promise<PostingAccounts> {
  if (request.kind === 'cash') {
    const { accountId, kind, reference } = request.body;
    const account = await trx
      .selectFrom('accounts')
      .select(accountColumns)
      .where('id', '=', accountId)
      .where('customer_id', 'is not', null)
      .executeTakeFirst();
    if (!account) throw accountNotFound();
    const cash = await trx
      .selectFrom('accounts')
      .select(accountColumns)
      .where('number', '=', 'INTERNAL_CASH')
      .executeTakeFirstOrThrow();
    return {
      source: kind === 'DEPOSIT' ? cash : account,
      target: kind === 'DEPOSIT' ? account : cash,
      type: kind,
      channel: 'CASH',
      receiptAccountId: account.id,
      reference,
    };
  }

  const { sourceAccountId, targetAccountId, beneficiaryId, purposeCode } = request.body;
  const source = await trx
    .selectFrom('accounts')
    .innerJoin('customers', 'customers.id', 'accounts.customer_id')
    .select(['accounts.id', 'accounts.customer_id'])
    .where('accounts.id', '=', sourceAccountId)
    .where('customers.user_id', '=', userId)
    .executeTakeFirst();
  if (!source?.customer_id) throw accountNotFound();

  const transfer = { source, channel: 'ONLINE' as const, purposeCode, receiptAccountId: source.id };
  if (targetAccountId) {
    const target = await trx
      .selectFrom('accounts')
      .select(accountColumns)
      .where('id', '=', targetAccountId)
      .where('customer_id', '=', source.customer_id)
      .executeTakeFirst();
    if (!target) throw accountNotFound();
    return { ...transfer, target, type: 'TRANSFER' };
  }

  if (!beneficiaryId) throw new AppError(400, 'VALIDATION', 'Choose a transfer destination.');
  const beneficiary = await trx
    .selectFrom('beneficiaries')
    .select(['bank_code', 'account_number', 'name'])
    .where('id', '=', beneficiaryId)
    .where('customer_id', '=', source.customer_id)
    .forShare()
    .executeTakeFirst();
  if (!beneficiary) throw new AppError(404, 'NOT_FOUND', 'Beneficiary not found.');

  if (beneficiary.bank_code === INTERNAL_BANK_CODE) {
    const target = await trx
      .selectFrom('accounts')
      .select(accountColumns)
      .where('number', '=', beneficiary.account_number)
      .where('customer_id', 'is not', null)
      .executeTakeFirst();
    if (!target) throw paymentNotCompleted();
    return { ...transfer, target, type: 'TRANSFER', beneficiaryName: beneficiary.name };
  }

  const target = await trx
    .selectFrom('accounts')
    .select(accountColumns)
    .where('number', '=', 'INTERNAL_EXTERNAL')
    .executeTakeFirstOrThrow();
  return {
    ...transfer,
    target,
    type: 'PAYMENT',
    beneficiaryName: beneficiary.name,
    external: { bankCode: beneficiary.bank_code, accountNumber: beneficiary.account_number },
  };
}

async function debitAndCredit(
  trx: DbTransaction,
  context: PostingContext,
  request: PostingRequest,
): Promise<{ receipt: TransactionReceipt; type: PostingAccounts['type'] }> {
  const amountPaise = request.body.amountPaise;
  if (amountPaise > MAX_TRANSACTION_PAISE) {
    throw new AppError(422, 'LIMIT', 'The amount exceeds the per-transaction limit.');
  }
  const posting = await resolveAccounts(trx, request, context.userId);
  if (posting.source.id === posting.target.id) {
    throw new AppError(400, 'VALIDATION', 'Choose two different accounts.');
  }
  const customerIds = [...new Set([posting.source.customer_id, posting.target.customer_id])]
    .filter((id) => id !== null)
    .sort();
  // All posting and restriction operations acquire customers before accounts in UUID order.
  await trx
    .selectFrom('customers')
    .select('id')
    .where('id', 'in', customerIds)
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const accounts = await trx
    .selectFrom('accounts')
    .select(['id', 'customer_id', 'balance_paise', 'restriction', 'closed_at'])
    .where('id', 'in', [posting.source.id, posting.target.id])
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const source = accounts.find((account) => account.id === posting.source.id);
  const target = accounts.find((account) => account.id === posting.target.id);
  if (!source || !target) throw accountNotFound();

  if (source.closed_at) throw accountClosed();
  if (source.restriction !== 'NONE') throw accountRestricted();
  if (target.closed_at || target.restriction === 'FULL') {
    if (request.kind === 'transfer') throw paymentNotCompleted();
    if (target.closed_at) throw accountClosed();
    throw accountRestricted();
  }

  if (source.customer_id && source.balance_paise < amountPaise) {
    throw new AppError(422, 'INSUFFICIENT_FUNDS', 'The account does not have enough balance.');
  }
  const written = await writePosting(trx, {
    ...posting,
    source,
    target,
    amountPaise,
    initiatedBy: context.userId,
    customerIds,
  });
  if (!written) throw new AppError(409, 'DUPLICATE', 'This cash reference is already in use.');
  if (request.kind === 'transfer' && request.body.warning) {
    await linkWarning(trx, written.id, request.body.warning);
  }

  return {
    type: posting.type,
    receipt: {
      transactionId: written.id,
      status: 'POSTED',
      amountPaise,
      postedAt: written.postedAt.toISOString(),
      balanceAfterPaise:
        posting.receiptAccountId === source.id ? written.sourceBalance : written.targetBalance,
    },
  };
}

/** Keeps the warning with the payment. It must be about this very payment, and used only once. */
async function linkWarning(
  trx: DbTransaction,
  transactionId: string,
  { id, answer }: NonNullable<TransferRequest['warning']>,
) {
  const linked = await trx
    .updateTable('payment_warnings as warning')
    .from('transactions as payment')
    .set({ transaction_id: transactionId, answer })
    .where('warning.id', '=', id)
    .where('warning.transaction_id', 'is', null)
    .where('payment.id', '=', transactionId)
    .whereRef('warning.source_account_id', '=', 'payment.source_account_id')
    .whereRef('warning.target_account_id', '=', 'payment.target_account_id')
    .whereRef('warning.amount_paise', '=', 'payment.amount_paise')
    .whereRef('warning.external_bank_code', 'is not distinct from', 'payment.external_bank_code')
    .whereRef(
      'warning.external_account_number',
      'is not distinct from',
      'payment.external_account_number',
    )
    .returning('warning.id')
    .executeTakeFirst();
  if (!linked) {
    throw new AppError(
      409,
      'WARNING_MISMATCH',
      'The warning does not belong to this payment. Go back and review the payment again.',
    );
  }
}

/**
 * Moves money between two accounts that the caller has locked and checked: one transaction, two
 * equal ledger entries and both balances. Returns nothing if the cash reference is already in use.
 */
export async function writePosting(trx: DbTransaction, posting: Posting) {
  const { source, target, amountPaise } = posting;
  const sourceBalance = source.balance_paise - amountPaise;
  const targetBalance = target.balance_paise + amountPaise;
  if (!Number.isSafeInteger(sourceBalance) || !Number.isSafeInteger(targetBalance)) {
    throw new AppError(422, 'LIMIT', 'This posting exceeds the supported balance limit.');
  }

  // All derived writes depend on the inserted posting. A duplicate cash reference
  // leaves the posting CTE empty and therefore leaves balances, entries and tasks untouched.
  const { rows } = await sql<{ id: string; posted_at: Date }>`
    with posting as (
      insert into transactions (
        type, channel, amount_paise, source_account_id, target_account_id, initiated_by,
        purpose_code, reference, beneficiary_name, external_bank_code, external_account_number,
        refund_of
      ) values (
        ${posting.type}, ${posting.channel}, ${amountPaise}, ${source.id}, ${target.id},
        ${posting.initiatedBy}, ${posting.purposeCode ?? null}, ${posting.reference ?? null},
        ${posting.beneficiaryName ?? null}, ${posting.external?.bankCode ?? null},
        ${posting.external?.accountNumber ?? null}, ${posting.refundOf ?? null}
      )
      on conflict (reference) do nothing
      returning id, posted_at, amount_paise, source_account_id, target_account_id
    ), entries as (
      insert into ledger_entries (transaction_id, account_id, direction, amount_paise, balance_after_paise)
      select id, source_account_id, 'DEBIT', amount_paise, ${sourceBalance}::bigint from posting
      union all
      select id, target_account_id, 'CREDIT', amount_paise, ${targetBalance}::bigint from posting
    ), balances as (
      update accounts set balance_paise = case
        when accounts.id = posting.source_account_id then ${sourceBalance}::bigint
        else ${targetBalance}::bigint
      end
      from posting
      where accounts.id in (posting.source_account_id, posting.target_account_id)
    ), sequences as (
      update customers set transaction_seq = transaction_seq + 1
      where id = any(${posting.customerIds}::uuid[]) and exists (select 1 from posting)
      returning id, transaction_seq
    ), tasks as (
      insert into outbox_tasks (transaction_id, customer_id, customer_seq)
      select posting.id, sequences.id, sequences.transaction_seq from posting cross join sequences
    )
    select id, posted_at from posting
  `.execute(trx);
  const transaction = rows[0];
  return (
    transaction && {
      id: transaction.id,
      postedAt: transaction.posted_at,
      sourceBalance,
      targetBalance,
    }
  );
}

async function completePosting(
  trx: DbTransaction,
  context: PostingContext,
  request: PostingRequest,
): Promise<{ response: PostingResponse; status: number; audit: AuditEvent }> {
  const auditContext = {
    actorId: context.userId,
    resourceType: 'transaction',
    requestId: context.requestId,
  };
  await sql`savepoint posting_work`.execute(trx);
  try {
    const { receipt, type } = await debitAndCredit(trx, context, request);
    return {
      response: receipt,
      status: 201,
      audit: {
        ...auditContext,
        action: 'transaction.posted',
        resourceId: receipt.transactionId,
        metadata: { type },
      },
    };
  } catch (err) {
    if (!(err instanceof AppError) || err.status >= 500) throw err;
    await sql`rollback to savepoint posting_work`.execute(trx);
    return {
      audit: { ...auditContext, action: 'transaction.rejected', metadata: { reason: err.code } },
      response: {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
          requestId: context.requestId,
        },
      },
      status: err.status,
    };
  }
}

export async function postTransaction(db: Db, context: PostingContext, request: PostingRequest) {
  // Hash the parsed fields so the same JSON fields in a different order replay the same receipt.
  const fields = Object.entries(request.body).sort(([a], [b]) => a.localeCompare(b));
  const hash = createHash('sha256')
    .update(JSON.stringify([request.kind, fields]))
    .digest('hex');
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await db.transaction().execute(async (trx) => {
        const claim = await trx
          .insertInto('idempotency_keys')
          .values({ user_id: context.userId, key: context.key, request_hash: hash })
          .onConflict((conflict) => conflict.columns(['user_id', 'key']).doNothing())
          .returning('key')
          .executeTakeFirst();
        if (!claim) {
          const stored = await trx
            .selectFrom('idempotency_keys')
            .select(['request_hash', 'response', 'status_code'])
            .where('user_id', '=', context.userId)
            .where('key', '=', context.key)
            .executeTakeFirstOrThrow();
          if (stored.request_hash !== hash) {
            throw new AppError(409, 'IDEMPOTENCY_MISMATCH', 'This request key was already used.');
          }
          if (!stored.response || !stored.status_code)
            throw new Error('Incomplete posting receipt');
          return { response: stored.response, status: stored.status_code };
        }

        const { response, status, audit } = await completePosting(trx, context, request);
        await trx
          .updateTable('idempotency_keys')
          .set({ response: JSON.stringify(response), status_code: status })
          .where('user_id', '=', context.userId)
          .where('key', '=', context.key)
          .execute();
        await writeAudit(trx, audit);
        return { response, status };
      });
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (attempt >= 3 || (code !== '40001' && code !== '40P01')) throw err;
    }
  }
}
