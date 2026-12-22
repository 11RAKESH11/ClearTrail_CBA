import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table customers add column transaction_seq bigint not null default 0`.execute(db);
  await sql`
    insert into accounts (customer_id, number, type)
    values (null, 'INTERNAL_CASH', 'INTERNAL'), (null, 'INTERNAL_EXTERNAL', 'INTERNAL')
  `.execute(db);
  await sql`
    create table transactions (
      id uuid primary key default gen_random_uuid(),
      type text not null check (type in ('TRANSFER', 'PAYMENT', 'DEPOSIT', 'WITHDRAWAL')),
      channel text not null check (channel in ('ONLINE', 'CASH', 'PAYROLL')),
      status text not null default 'POSTED' check (status = 'POSTED'),
      amount_paise bigint not null check (amount_paise between 1 and 500000000),
      source_account_id uuid not null references accounts (id),
      target_account_id uuid not null references accounts (id),
      purpose_code text check (purpose_code in ('FAMILY', 'BILLS', 'SAVINGS', 'OTHER', 'PAYROLL')),
      initiated_by uuid not null references users (id),
      reference text unique check (char_length(reference) between 4 and 40),
      external_bank_code text,
      external_account_number text check (external_account_number ~ '^[0-9]{8,18}$'),
      posted_at timestamptz not null default clock_timestamp(),
      check (source_account_id <> target_account_id),
      check ((type = 'PAYMENT') = (external_bank_code is not null)),
      check ((type = 'PAYMENT') = (external_account_number is not null)),
      check ((type in ('DEPOSIT', 'WITHDRAWAL')) = (reference is not null)),
      check ((channel = 'CASH') = (reference is not null))
    )
  `.execute(db);
  await sql`create index transactions_source_idx on transactions (source_account_id, posted_at desc)`.execute(
    db,
  );
  await sql`create index transactions_target_idx on transactions (target_account_id, posted_at desc)`.execute(
    db,
  );
  await sql`
    create table ledger_entries (
      transaction_id uuid not null references transactions (id),
      account_id uuid not null references accounts (id),
      direction text not null check (direction in ('DEBIT', 'CREDIT')),
      amount_paise bigint not null check (amount_paise > 0),
      balance_after_paise bigint not null,
      primary key (transaction_id, direction),
      unique (transaction_id, account_id)
    )
  `.execute(db);
  await sql`
    create table idempotency_keys (
      user_id uuid not null references users (id),
      key uuid not null,
      request_hash text not null,
      response jsonb,
      status_code integer,
      primary key (user_id, key),
      check ((response is null) = (status_code is null))
    )
  `.execute(db);
  await sql`
    create table outbox_tasks (
      id uuid primary key default gen_random_uuid(),
      transaction_id uuid not null references transactions (id),
      customer_id uuid not null references customers (id),
      customer_seq bigint not null check (customer_seq > 0),
      status text not null default 'PENDING' check (status in ('PENDING', 'DONE', 'FAILED')),
      attempts integer not null default 0 check (attempts between 0 and 5),
      next_attempt_at timestamptz not null default now(),
      last_error text,
      created_at timestamptz not null default now(),
      unique (transaction_id, customer_id),
      unique (customer_id, customer_seq)
    )
  `.execute(db);
  await sql`create index outbox_tasks_pending_idx on outbox_tasks (status, next_attempt_at)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table outbox_tasks, idempotency_keys, ledger_entries, transactions`.execute(db);
  await sql`delete from accounts where number in ('INTERNAL_CASH', 'INTERNAL_EXTERNAL')`.execute(
    db,
  );
  await sql`alter table customers drop column transaction_seq`.execute(db);
}
