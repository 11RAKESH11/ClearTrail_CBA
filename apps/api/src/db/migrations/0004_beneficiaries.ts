import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table beneficiaries (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid not null references customers (id),
      name text not null check (char_length(name) between 2 and 100),
      account_number text not null check (account_number ~ '^[0-9]{8,18}$'),
      bank_code text not null check (bank_code in ('DEMO', 'HARBOR')),
      created_at timestamptz not null default now(),
      unique (customer_id, bank_code, account_number)
    )`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table beneficiaries`.execute(db);
}
