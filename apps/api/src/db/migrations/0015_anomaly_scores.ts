import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // A score belongs to one row of daily facts, and disappears when those facts are replaced.
  await sql`
    create table anomaly_scores (
      customer_id uuid not null,
      day date not null,
      feature_version text not null,
      model_version text not null,
      run_id uuid not null references pipeline_runs (id),
      score double precision not null check (score between 0 and 1),
      percentile double precision not null check (percentile between 0 and 100),
      contributions jsonb not null,
      created_at timestamptz not null default clock_timestamp(),
      primary key (customer_id, day, model_version),
      foreign key (customer_id, feature_version, day)
        references customer_daily_features (customer_id, feature_version, day) on delete cascade
    );
    create index anomaly_scores_facts_idx on anomaly_scores (customer_id, feature_version, day);
    alter table pipeline_runs
      add column rows_scored integer not null default 0 check (rows_scored >= 0);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table anomaly_scores`.execute(db);
  await sql`alter table pipeline_runs drop column rows_scored`.execute(db);
}
