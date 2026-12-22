import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table pipeline_runs (
      id uuid primary key default gen_random_uuid(),
      feature_version text not null,
      mode text not null check (mode in ('INCREMENTAL', 'FULL')),
      status text not null default 'RUNNING' check (status in ('RUNNING', 'SUCCEEDED', 'FAILED')),
      customers_read integer not null default 0 check (customers_read >= 0),
      postings_read integer not null default 0 check (postings_read >= 0),
      rows_written integer not null default 0 check (rows_written >= 0),
      checks jsonb not null default '[]',
      error text,
      started_at timestamptz not null default clock_timestamp(),
      finished_at timestamptz,
      check ((status = 'RUNNING') = (finished_at is null)),
      check ((status = 'FAILED') = (error is not null))
    );
    create index pipeline_runs_started_idx on pipeline_runs (started_at desc);

    create table customer_daily_features (
      customer_id uuid not null references customers (id),
      day date not null,
      feature_version text not null,
      run_id uuid not null references pipeline_runs (id),
      through_seq bigint not null check (through_seq > 0),
      postings integer not null check (postings > 0),
      money_in_paise bigint not null check (money_in_paise >= 0),
      money_out_paise bigint not null check (money_out_paise >= 0),
      cash_in_paise bigint not null check (cash_in_paise between 0 and money_in_paise),
      largest_paise bigint not null check (largest_paise > 0),
      senders integer not null check (senders >= 0),
      receivers integer not null check (receivers >= 0),
      new_counterparties integer not null check (new_counterparties >= 0),
      night_postings integer not null check (night_postings between 0 and postings),
      busiest_ten_minutes integer not null check (busiest_ten_minutes between 1 and postings),
      idle_days integer not null check (idle_days >= 0),
      share_spent double precision not null check (share_spent >= 0),
      pass_through_3d double precision not null check (pass_through_3d between 0 and 1),
      counterparties_3d integer not null check (counterparties_3d >= 0),
      money_in_7d_paise bigint not null check (money_in_7d_paise >= money_in_paise),
      money_out_7d_paise bigint not null check (money_out_7d_paise >= money_out_paise),
      cash_deposits_7d integer not null check (cash_deposits_7d >= 0),
      in_30d_to_declared double precision check (in_30d_to_declared >= 0),
      in_to_usual double precision check (in_to_usual >= 0),
      out_to_usual double precision check (out_to_usual >= 0),
      primary key (customer_id, feature_version, day)
    );
    create index customer_daily_features_day_idx on customer_daily_features (feature_version, day);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table customer_daily_features, pipeline_runs`.execute(db);
}
