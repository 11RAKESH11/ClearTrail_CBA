import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // A warning that a customer saw before a payment that is unusual for them. It gets the payment
  // and the customer's answer if they went ahead. Without them, the payment was not made.
  await sql`
    create table payment_warnings (
      id uuid primary key default gen_random_uuid(),
      source_account_id uuid not null references accounts (id),
      target_account_id uuid not null references accounts (id),
      external_bank_code text,
      external_account_number text,
      amount_paise bigint not null check (amount_paise > 0),
      reason text not null check (reason in ('REPORTED_PAYEE', 'NEW_PAYEE', 'MUCH_MORE')),
      recent_paise bigint not null check (recent_paise >= 0),
      usual_paise bigint check (usual_paise > 0),
      largest_paise bigint check (largest_paise > 0),
      transaction_id uuid unique references transactions (id),
      answer text check (answer in ('DANGER', 'PROFIT', 'SELLER', 'NEW_NUMBER', 'NONE')),
      created_at timestamptz not null default clock_timestamp(),
      check ((external_bank_code is null) = (external_account_number is null)),
      check ((transaction_id is null) = (answer is null))
    );
    create index payment_warnings_source_idx on payment_warnings (source_account_id, created_at);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table payment_warnings`.execute(db);
}
