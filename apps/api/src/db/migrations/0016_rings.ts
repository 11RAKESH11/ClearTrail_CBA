import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // The finder keeps the first three tables up to date. Reviews are written by people and stay.
  // A payment can be received and passed on once only, so two rings can never count the same money.
  await sql`
    create table rings (
      id uuid primary key default gen_random_uuid(),
      finder_version text not null,
      run_id uuid not null references pipeline_runs (id),
      strength double precision not null check (strength > 0),
      payments integer not null check (payments > 0),
      moved_paise bigint not null check (moved_paise > 0),
      started_at timestamptz not null,
      ended_at timestamptz not null check (ended_at >= started_at),
      merged_into uuid references rings (id) check (merged_into <> id),
      created_at timestamptz not null default clock_timestamp(),
      updated_at timestamptz not null default clock_timestamp(),
      version integer not null default 1
    );

    create table ring_members (
      ring_id uuid not null references rings (id),
      customer_id uuid not null references customers (id),
      position integer not null check (position >= 0),
      primary key (ring_id, customer_id)
    );
    create index ring_members_customer_idx on ring_members (customer_id);

    create table ring_handovers (
      ring_id uuid not null references rings (id),
      trail integer not null check (trail >= 0),
      step integer not null check (step >= 0),
      customer_id uuid not null references customers (id),
      received_id uuid not null unique references transactions (id),
      passed_on_id uuid not null unique references transactions (id),
      evidence double precision not null check (evidence > 0),
      primary key (ring_id, trail, step)
    );

    create table ring_reviews (
      id uuid primary key default gen_random_uuid(),
      ring_id uuid not null references rings (id),
      reviewer_id uuid not null references users (id),
      outcome text not null check (outcome in ('SUSPICIOUS_SIMULATED', 'NOT_SUSPICIOUS', 'INCONCLUSIVE')),
      reason text not null check (char_length(reason) between 1 and 2000),
      payment_ids uuid[] not null check (cardinality(payment_ids) > 0),
      created_at timestamptz not null default clock_timestamp()
    );
    create index ring_reviews_ring_idx on ring_reviews (ring_id, created_at desc);

    alter table pipeline_runs
      add column finder_version text,
      add column rings_found integer not null default 0 check (rings_found >= 0);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table ring_reviews, ring_handovers, ring_members, rings`.execute(db);
  await sql`alter table pipeline_runs drop column finder_version, drop column rings_found`.execute(
    db,
  );
}
