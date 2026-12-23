import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // A refund is a posting of its own that points at the payment it gives back. The payment itself
  // never changes. A payment can be refunded once, whatever the code does.
  await sql`
    alter table transactions
      drop constraint transactions_type_check,
      drop constraint transactions_channel_check,
      add constraint transactions_type_check
        check (type in ('TRANSFER', 'PAYMENT', 'DEPOSIT', 'WITHDRAWAL', 'REFUND')),
      add constraint transactions_channel_check
        check (channel in ('ONLINE', 'CASH', 'PAYROLL', 'BANK')),
      add column refund_of uuid unique references transactions (id),
      add constraint transactions_refund_check check ((type = 'REFUND') = (refund_of is not null)),
      add constraint transactions_bank_check check ((type = 'REFUND') = (channel = 'BANK'));

    alter table approvals
      drop constraint approvals_kind_check,
      add constraint approvals_kind_check check (kind in (
        'ALERT_DISPOSITION', 'ACCOUNT_RESTRICTION', 'CASE_CLOSURE', 'RULE_ACTIVATION',
        'RISK_OVERRIDE', 'PAYMENT_REFUND'
      ));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Fails while there are refunds or requests for them, because postings are never deleted.
  await sql`
    alter table approvals
      drop constraint approvals_kind_check,
      add constraint approvals_kind_check check (kind in (
        'ALERT_DISPOSITION', 'ACCOUNT_RESTRICTION', 'CASE_CLOSURE', 'RULE_ACTIVATION',
        'RISK_OVERRIDE'
      ));

    alter table transactions
      drop constraint transactions_type_check,
      drop constraint transactions_channel_check,
      drop column refund_of,
      drop constraint transactions_bank_check,
      add constraint transactions_type_check
        check (type in ('TRANSFER', 'PAYMENT', 'DEPOSIT', 'WITHDRAWAL')),
      add constraint transactions_channel_check check (channel in ('ONLINE', 'CASH', 'PAYROLL'));
  `.execute(db);
}
