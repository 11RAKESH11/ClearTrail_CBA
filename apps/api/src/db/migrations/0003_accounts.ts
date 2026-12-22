import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create sequence account_numbers start with 100000000001`.execute(db);
  await sql`
    create table accounts (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid references customers (id),
      number text not null unique default nextval('account_numbers')::text,
      type text not null check (type in ('SAVINGS', 'CURRENT', 'INTERNAL')),
      balance_paise bigint not null default 0
        check (customer_id is null or balance_paise >= 0),
      restriction text not null default 'NONE' check (restriction in ('NONE', 'DEBIT', 'FULL')),
      closed_at timestamptz,
      created_at timestamptz not null default now(),
      check ((type = 'INTERNAL') = (customer_id is null))
    )`.execute(db);
  await sql`create index accounts_customer_idx on accounts (customer_id)`.execute(db);
  await sql`
    insert into accounts (customer_id, type)
    select id, 'SAVINGS' from customers order by created_at, id
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table accounts`.execute(db);
  await sql`drop sequence account_numbers`.execute(db);
}
