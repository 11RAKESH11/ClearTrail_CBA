import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table backtest_runs (
      id uuid primary key default gen_random_uuid(),
      created_by uuid not null references users (id),
      from_at timestamptz not null,
      through_at timestamptz not null,
      baseline jsonb not null,
      candidate jsonb not null,
      status text not null default 'PENDING' check (status in ('PENDING', 'DONE', 'FAILED')),
      summary jsonb,
      error text,
      created_at timestamptz not null default clock_timestamp(),
      finished_at timestamptz,
      check (from_at < through_at)
    );
    create index backtest_runs_queue_idx on backtest_runs (status, created_at);

    create table backtest_hits (
      run_id uuid not null references backtest_runs (id),
      transaction_id uuid not null references transactions (id),
      customer_id uuid not null references customers (id),
      difference text not null check (difference in ('ADDED', 'REMOVED', 'UNCHANGED')),
      baseline_score integer not null check (baseline_score between 0 and 100),
      candidate_score integer not null check (candidate_score between 0 and 100),
      primary key (run_id, transaction_id, customer_id)
    );

    create table coverage_runs (
      id uuid primary key default gen_random_uuid(),
      label_hash text not null unique check (label_hash ~ '^[0-9a-f]{64}$'),
      generator_version text not null,
      scorecard jsonb not null,
      created_at timestamptz not null default clock_timestamp()
    );
    create index transactions_posted_at_idx on transactions (posted_at, id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index transactions_posted_at_idx`.execute(db);
  await sql`drop table coverage_runs, backtest_hits, backtest_runs`.execute(db);
}
