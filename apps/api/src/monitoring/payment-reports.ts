import {
  INTERNAL_BANK_CODE,
  maskAccountNumber,
  type BankCode,
  type PaymentReportReason,
  type TransactionType,
} from '@cleartrail/core';
import { sql, type Selectable } from 'kysely';
import type { AccountsTable, ApprovalsTable, Executor } from '../db/database';

/** Customers can report payments they sent to somebody else. Cash is settled at the counter. */
export function isReportable(payment: {
  type: TransactionType;
  sender: string | null;
  receiver: string | null;
}): boolean {
  return (
    (payment.type === 'TRANSFER' || payment.type === 'PAYMENT') &&
    payment.sender !== null &&
    payment.sender !== payment.receiver
  );
}

/**
 * True for an alert about a reported payment. Both sides of a payment can have an alert about it,
 * and whoever reviews either one should know what the customer said.
 */
export const reportedByCustomer = sql<boolean>`(
  exists (select from payment_reports where payment_reports.alert_id = alerts.id)
  or exists (
    select from alert_evaluations
    join evaluations on evaluations.id = alert_evaluations.evaluation_id
    join payment_reports on payment_reports.transaction_id = evaluations.transaction_id
    where alert_evaluations.alert_id = alerts.id
  )
)`;

interface ReportAccount {
  id: string;
  type: AccountsTable['type'];
  number: string;
  restriction: 'NONE' | 'DEBIT' | 'FULL';
  /** A change to the restriction waits for a supervisor. */
  requestPending: boolean;
}

/** The latest request to give a payment back. Once approved, the money has moved. */
interface RefundRequest {
  status: Selectable<ApprovalsTable>['status'];
  amountPaise: number;
  decisionReason: string | null;
  decidedAt: Date | null;
}

export interface ReportedPayment {
  id: string;
  /** The alert this report opened or joined. */
  alertId: string;
  reason: PaymentReportReason;
  note: string | null;
  reportedAt: Date;
  /** The customer who sent the payment and reported it. */
  sender: {
    id: string;
    name: string;
    accountsLocked: number;
    restrictedAccounts: ReportAccount[];
  };
  payment: {
    id: string;
    amountPaise: number;
    postedAt: Date;
    /** Where a refund goes back to. */
    fromAccount: string;
    refund: RefundRequest | null;
  };
  receiver: {
    /** As the sender had saved it, which can differ from the name of the holder. */
    payeeName: string | null;
    bankCode: BankCode;
    accountNumber: string;
    /** Empty when the account is at another bank. */
    account:
      | (ReportAccount & {
          closedAt: Date | null;
          holder: { id: string; name: string };
          balancePaise: number;
          /** What the holder has sent on or taken out after this payment came in. */
          sentSincePaise: number;
          /** Other reported payments into this account that were not refunded. */
          otherReports: number;
        })
      | null;
  };
}

/**
 * What customers reported about these payments, or about the payments in these alerts, and where
 * that money is now.
 */
export async function reportedPayments(
  db: Executor,
  about: { alertIds: string[] } | { paymentIds: string[] },
): Promise<ReportedPayment[]> {
  const ids = 'alertIds' in about ? about.alertIds : about.paymentIds;
  if (!ids.length) return [];
  const rows = await db
    .selectFrom('payment_reports as report')
    .innerJoin('transactions as payment', 'payment.id', 'report.transaction_id')
    .innerJoin('customers as sender', 'sender.id', 'report.customer_id')
    .innerJoin('users as sender_user', 'sender_user.id', 'sender.user_id')
    .innerJoin('accounts as source', 'source.id', 'payment.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'payment.target_account_id')
    .leftJoin('customers as holder', 'holder.id', 'target.customer_id')
    .leftJoin('users as holder_user', 'holder_user.id', 'holder.user_id')
    .select([
      'report.id',
      'report.alert_id as alertId',
      'report.reason',
      'report.note',
      'report.created_at as reportedAt',
      'report.accounts_locked as accountsLocked',
      'sender.id as senderId',
      'sender_user.full_name as senderName',
      'payment.id as paymentId',
      'payment.amount_paise as amountPaise',
      'payment.posted_at as postedAt',
      'payment.beneficiary_name as payeeName',
      'payment.external_bank_code as externalBankCode',
      'payment.external_account_number as externalAccountNumber',
      'source.number as sourceNumber',
      'target.id as targetId',
      'target.number as targetNumber',
      'holder.id as holderId',
      'holder_user.full_name as holderName',
    ])
    .select([
      sql<number>`(
        select coalesce(sum(later.amount_paise), 0)::bigint from transactions later
        where later.source_account_id = target.id and later.posted_at > payment.posted_at
          and later.type != 'REFUND'
      )`.as('sentSincePaise'),
      sql<number>`(
        select count(*) from payment_reports other
        join transactions paid on paid.id = other.transaction_id
        where paid.target_account_id = target.id and other.id != report.id
          and not exists (select from transactions back where back.refund_of = paid.id)
      )`.as('otherReports'),
    ])
    .where((eb) =>
      'paymentIds' in about
        ? eb('report.transaction_id', 'in', ids)
        : eb.or([
            eb('report.alert_id', 'in', ids),
            eb(
              'report.transaction_id',
              'in',
              eb
                .selectFrom('alert_evaluations')
                .innerJoin('evaluations', 'evaluations.id', 'alert_evaluations.evaluation_id')
                .select('evaluations.transaction_id')
                .where('alert_evaluations.alert_id', 'in', ids),
            ),
          ]),
    )
    .orderBy('report.created_at', 'desc')
    .orderBy('report.id')
    .execute();
  if (!rows.length) return [];

  const refunds = await db
    .selectFrom('approvals')
    .distinctOn('resource_id')
    .select([
      'resource_id as paymentId',
      'status',
      sql<number>`(payload ->> 'amountPaise')::bigint`.as('amountPaise'),
      'decision_reason as decisionReason',
      'decided_at as decidedAt',
    ])
    .where('kind', '=', 'PAYMENT_REFUND')
    .where(
      'resource_id',
      'in',
      rows.map((row) => row.paymentId),
    )
    .orderBy('resource_id')
    .orderBy('created_at', 'desc')
    .execute();
  const refundOf = (id: string) => {
    const found = refunds.find(({ paymentId }) => paymentId === id);
    if (!found) return null;
    const { status, amountPaise, decisionReason, decidedAt } = found;
    return { status, amountPaise, decisionReason, decidedAt };
  };

  const accounts = await db
    .selectFrom('accounts')
    .select([
      'id',
      'customer_id as customerId',
      'number',
      'type',
      'restriction',
      'closed_at as closedAt',
      'balance_paise as balancePaise',
    ])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom('approvals')
            .select('approvals.id')
            .whereRef('approvals.resource_id', '=', 'accounts.id')
            .where('approvals.kind', '=', 'ACCOUNT_RESTRICTION')
            .where('approvals.status', '=', 'PENDING'),
        )
        .$castTo<boolean>()
        .as('requestPending'),
    )
    .where((eb) =>
      eb.or([
        eb(
          'id',
          'in',
          rows.map((row) => row.targetId),
        ),
        eb(
          'customer_id',
          'in',
          rows.map((row) => row.senderId),
        ),
      ]),
    )
    .orderBy('number')
    .execute();
  const view = ({ id, type, number, restriction, requestPending }: (typeof accounts)[number]) => ({
    id,
    type,
    number: maskAccountNumber(number),
    restriction,
    requestPending,
  });

  return rows.map((row) => {
    const received = accounts.find(({ id }) => id === row.targetId);
    return {
      id: row.id,
      alertId: row.alertId,
      reason: row.reason,
      note: row.note,
      reportedAt: row.reportedAt,
      sender: {
        id: row.senderId,
        name: row.senderName,
        accountsLocked: row.accountsLocked,
        restrictedAccounts: accounts
          .filter(
            (account) =>
              account.customerId === row.senderId &&
              account.restriction !== 'NONE' &&
              !account.closedAt,
          )
          .map(view),
      },
      payment: {
        id: row.paymentId,
        amountPaise: row.amountPaise,
        postedAt: row.postedAt,
        fromAccount: maskAccountNumber(row.sourceNumber),
        refund: refundOf(row.paymentId),
      },
      receiver: {
        payeeName: row.payeeName,
        bankCode: row.externalBankCode ?? INTERNAL_BANK_CODE,
        accountNumber: maskAccountNumber(row.externalAccountNumber ?? row.targetNumber),
        account:
          received && row.holderId && row.holderName
            ? {
                ...view(received),
                closedAt: received.closedAt,
                holder: { id: row.holderId, name: row.holderName },
                balancePaise: received.balancePaise,
                sentSincePaise: row.sentSincePaise,
                otherReports: row.otherReports,
              }
            : null,
      },
    };
  });
}
