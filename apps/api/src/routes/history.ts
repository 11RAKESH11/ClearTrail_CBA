import {
  BANKS,
  hasPermission,
  INTERNAL_BANK_CODE,
  maskAccountNumber,
  TRANSACTION_TYPES,
  type BankCode,
} from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authOf, requirePermission, type AuthContext } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, uuidParam } from '../http/validate';
import { isReportable } from '../monitoring/payment-reports';

const day = z.iso.date();
const dateFilter = z.union([day, z.iso.datetime({ offset: true })]);
const integerParam = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int());
const listSchema = z.strictObject({
  from: dateFilter.optional(),
  to: dateFilter.optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  minAmount: integerParam.optional(),
  maxAmount: integerParam.optional(),
  page: integerParam.pipe(z.number().min(1).max(1_000_000)).default(1),
  pageSize: integerParam.pipe(z.number().min(1).max(100)).default(25),
});
const searchSchema = listSchema.extend({
  accountId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  scope: z.enum(['all', 'mine']).optional(),
});
const statementSchema = z.strictObject({ from: day, to: day });
type ListFilters = z.infer<typeof searchSchema>;

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

function istDateStart(value: string) {
  return new Date(`${value}T00:00:00+05:30`);
}

function invalidRange(message: string) {
  return new AppError(400, 'VALIDATION', message);
}

function transactions(db: Executor) {
  return db
    .selectFrom('transactions as txn')
    .innerJoin('accounts as source', 'source.id', 'txn.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'txn.target_account_id')
    .leftJoin('customers as sender', 'sender.id', 'source.customer_id')
    .leftJoin('customers as recipient', 'recipient.id', 'target.customer_id')
    .leftJoin('payment_reports as report', 'report.transaction_id', 'txn.id')
    .leftJoin('transactions as refund', 'refund.refund_of', 'txn.id')
    .leftJoin('transactions as refunded', 'refunded.id', 'txn.refund_of');
}

function search(db: Executor, filters: ListFilters) {
  let query = transactions(db);
  const from =
    filters.from &&
    (filters.from.length === 10 ? istDateStart(filters.from) : new Date(filters.from));
  const dateOnlyTo = filters.to?.length === 10;
  const to =
    filters.to &&
    (dateOnlyTo ? new Date(istDateStart(filters.to).getTime() + DAY_MS) : new Date(filters.to));
  if (from && to && (from > to || (dateOnlyTo && from.getTime() === to.getTime()))) {
    throw invalidRange('From must be on or before To.');
  }
  const { type, minAmount, maxAmount, accountId, customerId } = filters;
  if (minAmount !== undefined && maxAmount !== undefined && minAmount > maxAmount) {
    throw invalidRange('Minimum amount must be no greater than maximum amount.');
  }

  if (from) query = query.where('txn.posted_at', '>=', from);
  if (to) query = query.where('txn.posted_at', dateOnlyTo ? '<' : '<=', to);
  if (type) query = query.where('txn.type', '=', type);
  if (minAmount !== undefined) query = query.where('txn.amount_paise', '>=', minAmount);
  if (maxAmount !== undefined) query = query.where('txn.amount_paise', '<=', maxAmount);
  if (accountId) {
    query = query.where((eb) =>
      eb.or([
        eb('txn.source_account_id', '=', accountId),
        eb('txn.target_account_id', '=', accountId),
      ]),
    );
  }
  if (customerId) {
    query = query.where((eb) =>
      eb.or([eb('source.customer_id', '=', customerId), eb('target.customer_id', '=', customerId)]),
    );
  }
  return query;
}

const fields = [
  'txn.id',
  'txn.type',
  'txn.channel',
  'txn.status',
  'txn.amount_paise as amountPaise',
  'txn.posted_at as postedAt',
  'txn.purpose_code as purposeCode',
  'txn.reference',
  'txn.beneficiary_name as beneficiaryName',
  'txn.external_bank_code as externalBankCode',
  'txn.external_account_number as externalAccountNumber',
  'source.id as sourceId',
  'source.type as sourceType',
  'source.number as sourceNumber',
  'sender.user_id as sourceOwner',
  'target.id as targetId',
  'target.type as targetType',
  'target.number as targetNumber',
  'recipient.user_id as targetOwner',
  'report.reason as reportReason',
  'report.created_at as reportedAt',
  'refund.id as refundId',
  'refund.amount_paise as refundPaise',
  'refund.posted_at as refundAt',
  'refunded.id as refundedId',
  'refunded.amount_paise as refundedPaise',
  'refunded.posted_at as refundedAt',
] as const;

function transactionView(db: Executor) {
  return transactions(db).select(fields);
}

type TransactionRow = Awaited<
  ReturnType<ReturnType<typeof transactionView>['executeTakeFirstOrThrow']>
>;

function party(
  label: string,
  accountId: string | null,
  number: string | null,
  bankCode: BankCode | null,
) {
  return {
    label,
    accountId,
    accountNumber: number ? maskAccountNumber(number) : null,
    bankCode,
  };
}

function toView(row: TransactionRow, auth: AuthContext) {
  const staff = hasPermission(auth.role, 'customers.read');
  const ownSource = row.sourceOwner === auth.userId;
  const ownTarget = row.targetOwner === auth.userId;
  const beneficiaryName = staff || ownSource ? row.beneficiaryName : null;
  const source =
    row.sourceType === 'INTERNAL'
      ? party('Cash counter', null, null, null)
      : party(
          'Demo Bank account',
          staff || ownSource ? row.sourceId : null,
          row.sourceNumber,
          INTERNAL_BANK_CODE,
        );

  let target;
  if (row.externalBankCode) {
    target = party(
      beneficiaryName ?? BANKS[row.externalBankCode],
      null,
      row.externalAccountNumber,
      row.externalBankCode,
    );
  } else if (row.targetType === 'INTERNAL') {
    target = party('Cash counter', null, null, null);
  } else {
    target = party(
      beneficiaryName ?? 'Demo Bank account',
      staff || ownTarget ? row.targetId : null,
      row.targetNumber,
      INTERNAL_BANK_CODE,
    );
  }

  return {
    id: row.id,
    type: row.type,
    channel: row.channel,
    status: row.status,
    amountPaise: row.amountPaise,
    postedAt: row.postedAt,
    purposeCode: row.purposeCode,
    reference: row.reference,
    source,
    target,
    // Only the sender and staff learn of a report. Telling the person who was paid would warn them.
    report:
      row.reportReason && (staff || ownSource)
        ? { reason: row.reportReason, reportedAt: row.reportedAt }
        : null,
    canReport:
      ownSource &&
      !row.reportReason &&
      isReportable({ type: row.type, sender: row.sourceOwner, receiver: row.targetOwner }),
    // The money that came back from this payment, or the payment that this money came back from.
    refund: row.refundId
      ? { id: row.refundId, amountPaise: row.refundPaise, postedAt: row.refundAt }
      : null,
    refundOf: row.refundedId
      ? { id: row.refundedId, amountPaise: row.refundedPaise, postedAt: row.refundedAt }
      : null,
  };
}

async function allowedAccount(db: Executor, id: string, auth: AuthContext) {
  const own = hasPermission(auth.role, 'banking.own');
  if (!own && !hasPermission(auth.role, 'customers.read')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.');
  }
  let query = db
    .selectFrom('accounts')
    .innerJoin('customers', 'customers.id', 'accounts.customer_id')
    .select(['accounts.id', 'customers.id as customerId'])
    .where('accounts.id', '=', id);
  if (own) query = query.where('customers.user_id', '=', auth.userId);
  const account = await query.executeTakeFirst();
  if (!account) throw new AppError(404, 'NOT_FOUND', 'Account not found.');
  return account;
}

function ledger(db: Executor, account: { id: string; customerId: string }, filters: ListFilters) {
  return search(db, filters)
    .innerJoin('ledger_entries as entry', (join) =>
      join.onRef('entry.transaction_id', '=', 'txn.id').on('entry.account_id', '=', account.id),
    )
    .leftJoin('outbox_tasks as task', (join) =>
      join
        .onRef('task.transaction_id', '=', 'txn.id')
        .on('task.customer_id', '=', account.customerId),
    );
}

const entryFields = ['entry.direction', 'entry.balance_after_paise as balanceAfterPaise'] as const;

function csvCell(value: string) {
  const safe =
    /^[\t\r\n]/.test(value) || /^[=+\-@＝＋－＠]/u.test(value.trimStart()) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvRupees(paise: number) {
  const amount = BigInt(paise);
  const magnitude = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '-' : ''}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`;
}

function postedAtIst(date: Date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().replace('Z', '+05:30');
}

export function historyRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  const authn = authenticate(db, tokens);

  router.get('/:id/transactions', authn, async (req, res) => {
    const auth = authOf(req);
    const accountId = uuidParam(req.params.id);
    const filters = parse(listSchema, req.query);
    const { page, pageSize } = filters;
    const result = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const account = await allowedAccount(trx, accountId, auth);
        const base = ledger(trx, account, { ...filters, accountId });
        const { total } = await base
          .select((eb) => eb.fn.countAll<number>().as('total'))
          .executeTakeFirstOrThrow();
        const rows = await base
          .select([...fields, ...entryFields])
          .orderBy('txn.posted_at', 'desc')
          .orderBy('task.customer_seq', (ob) => ob.desc().nullsLast())
          .orderBy('txn.id', 'desc')
          .offset((page - 1) * pageSize)
          .limit(pageSize)
          .execute();
        const items = rows.map((row) => ({
          ...toView(row, auth),
          direction: row.direction,
          balanceAfterPaise: row.balanceAfterPaise,
        }));
        return { items, total };
      });
    res.json(result);
  });

  router.get('/:id/statement', authn, async (req, res) => {
    const auth = authOf(req);
    const accountId = uuidParam(req.params.id);
    const period = parse(statementSchema, req.query);
    const from = istDateStart(period.from);
    const to = new Date(istDateStart(period.to).getTime() + DAY_MS);
    const duration = to.getTime() - from.getTime();
    if (duration <= 0 || duration > 366 * DAY_MS) {
      throw invalidRange('Choose a date range of at most 366 days with From on or before To.');
    }

    const { rows, opening } = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const account = await allowedAccount(trx, accountId, auth);
        const base = ledger(trx, account, { accountId, page: 1, pageSize: 25 });
        const rows = await base
          .where('txn.posted_at', '>=', from)
          .where('txn.posted_at', '<', to)
          .select([...fields, ...entryFields])
          .orderBy('txn.posted_at')
          .orderBy('task.customer_seq', (ob) => ob.asc().nullsFirst())
          .orderBy('txn.id')
          .execute();
        const first = rows[0];
        if (first) {
          const firstChange = first.direction === 'CREDIT' ? first.amountPaise : -first.amountPaise;
          return { rows, opening: first.balanceAfterPaise - firstChange };
        }
        const previous = await base
          .where('txn.posted_at', '<', from)
          .select('entry.balance_after_paise')
          .orderBy('txn.posted_at', 'desc')
          .orderBy('task.customer_seq', (ob) => ob.desc().nullsLast())
          .orderBy('txn.id', 'desc')
          .limit(1)
          .executeTakeFirst();
        return { rows, opening: previous?.balance_after_paise ?? 0 };
      });
    const data = [
      'Posted at (IST),Type,Transaction ID,Counterparty,Reference,Debit (INR),Credit (INR),Balance (INR)',
      `,Opening balance,,,,,,${csvRupees(opening)}`,
    ];
    for (const row of rows) {
      const view = toView(row, auth);
      const counterparty = row.direction === 'DEBIT' ? view.target : view.source;
      const description = [counterparty.label, counterparty.accountNumber]
        .filter(Boolean)
        .join(' ');
      data.push(
        [
          postedAtIst(row.postedAt),
          row.type,
          row.id,
          csvCell(description),
          csvCell(row.reference ?? ''),
          row.direction === 'DEBIT' ? csvRupees(row.amountPaise) : '',
          row.direction === 'CREDIT' ? csvRupees(row.amountPaise) : '',
          csvRupees(row.balanceAfterPaise),
        ].join(','),
      );
    }
    data.push(`,Closing balance,,,,,,${csvRupees(rows.at(-1)?.balanceAfterPaise ?? opening)}`);
    res
      .attachment(`statement-${period.from}-to-${period.to}.csv`)
      .type('text/csv')
      .send(`${data.join('\r\n')}\r\n`);
  });
  return router;
}

export function transactionRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  router.use(authenticate(db, tokens));

  router.get('/', requirePermission('customers.read'), async (req, res) => {
    const auth = authOf(req);
    const filters = parse(searchSchema, req.query);
    const { page, pageSize } = filters;
    const result = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        let base = search(trx, filters);
        if (filters.scope === 'mine') {
          base = base.where((eb) =>
            eb.or([
              eb.exists(
                eb
                  .selectFrom('alerts as assigned_alert')
                  .select('assigned_alert.id')
                  .where('assigned_alert.assignee_id', '=', auth.userId)
                  .where((where) =>
                    where.or([
                      where('assigned_alert.customer_id', '=', where.ref('source.customer_id')),
                      where('assigned_alert.customer_id', '=', where.ref('target.customer_id')),
                    ]),
                  ),
              ),
              eb.exists(
                eb
                  .selectFrom('cases as owned_case')
                  .select('owned_case.id')
                  .where('owned_case.owner_id', '=', auth.userId)
                  .where((where) =>
                    where.or([
                      where('owned_case.customer_id', '=', where.ref('source.customer_id')),
                      where('owned_case.customer_id', '=', where.ref('target.customer_id')),
                    ]),
                  ),
              ),
            ]),
          );
        }
        const { total } = await base
          .select((eb) => eb.fn.countAll<number>().as('total'))
          .executeTakeFirstOrThrow();
        const rows = await base
          .select(fields)
          .orderBy('txn.posted_at', 'desc')
          .orderBy('txn.id', 'desc')
          .offset((page - 1) * pageSize)
          .limit(pageSize)
          .execute();
        return { items: rows.map((row) => toView(row, auth)), total };
      });
    res.json(result);
  });

  router.get('/:id', async (req, res) => {
    const auth = authOf(req);
    let query = transactionView(db).where('txn.id', '=', uuidParam(req.params.id));
    if (hasPermission(auth.role, 'banking.own')) {
      query = query.where((eb) =>
        eb.or([eb('sender.user_id', '=', auth.userId), eb('recipient.user_id', '=', auth.userId)]),
      );
    } else if (hasPermission(auth.role, 'cash.post')) {
      query = query.where('txn.initiated_by', '=', auth.userId);
    } else if (!hasPermission(auth.role, 'customers.read')) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.');
    }
    const row = await query.executeTakeFirst();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Transaction not found.');
    res.json(toView(row, auth));
  });
  return router;
}
