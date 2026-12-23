import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // A customer's word that something is wrong with a payment they sent. A payment has one sender,
  // so it can be reported once.
  await sql`
    create table payment_reports (
      id uuid primary key default gen_random_uuid(),
      transaction_id uuid not null unique references transactions (id),
      customer_id uuid not null references customers (id),
      alert_id uuid not null references alerts (id),
      reason text not null check (reason in ('NOT_ME', 'TRICKED')),
      note text check (char_length(note) between 1 and 1000),
      accounts_locked integer not null check (accounts_locked >= 0),
      created_at timestamptz not null default clock_timestamp()
    );
    create index payment_reports_alert_idx on payment_reports (alert_id);
  `.execute(db);

  // Every check that belongs to an alert: those that raised it, and the check of each payment
  // that was reported in it, whatever that check found.
  await sql`
    create view alert_evidence as
      select alert_id, evaluation_id from alert_evaluations
      union
      select report.alert_id, evaluations.id
      from payment_reports report
      join alerts on alerts.id = report.alert_id
      join evaluations on evaluations.transaction_id = report.transaction_id
        and evaluations.customer_id = alerts.customer_id
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop view alert_evidence`.execute(db);
  await sql`drop table payment_reports`.execute(db);
}
