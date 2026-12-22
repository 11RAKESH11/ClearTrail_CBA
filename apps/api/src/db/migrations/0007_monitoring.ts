import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table aml_rules (
      id uuid primary key default gen_random_uuid(),
      code text not null unique,
      name text not null,
      description text not null,
      checklist jsonb not null
    );

    create table aml_rule_versions (
      id uuid primary key default gen_random_uuid(),
      rule_id uuid not null references aml_rules (id),
      version integer not null check (version > 0),
      params jsonb not null,
      points integer not null check (points between 0 and 100),
      floor text check (floor in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      policy text not null check (policy in ('ALWAYS', 'BY_SCORE')),
      enabled boolean not null,
      status text not null check (status in ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED', 'REJECTED')),
      author_id uuid references users (id),
      approver_id uuid references users (id),
      created_at timestamptz not null default now(),
      check (approver_id is null or approver_id <> author_id),
      unique (rule_id, version)
    );

    create unique index aml_rule_versions_active_idx on aml_rule_versions (rule_id) where status = 'ACTIVE';

    create table customer_risk_history (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid not null references customers (id),
      rating text not null check (rating in ('LOW', 'MEDIUM', 'HIGH')),
      factors jsonb not null,
      source text not null check (source in ('COMPUTED', 'OVERRIDE')),
      reason text,
      actor_id uuid references users (id),
      created_at timestamptz not null default clock_timestamp()
    );

    create index customer_risk_history_customer_idx on customer_risk_history (customer_id, created_at desc, id);

    create table evaluations (
      id uuid primary key default gen_random_uuid(),
      transaction_id uuid not null references transactions (id),
      customer_id uuid not null references customers (id),
      customer_seq bigint not null,
      raw_points integer not null check (raw_points >= 0),
      score integer not null check (score between 0 and 100),
      context_points integer not null check (context_points in (0, 10, 20)),
      floor text check (floor in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      level text not null check (level in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      alert_required boolean not null,
      rule_set jsonb not null,
      risk_context jsonb not null,
      engine_version text not null,
      created_at timestamptz not null default clock_timestamp(),
      unique (transaction_id, customer_id)
    );

    create table evaluation_results (
      evaluation_id uuid not null references evaluations (id),
      rule_version_id uuid not null references aml_rule_versions (id),
      code text not null,
      version integer not null,
      matched boolean not null,
      observed jsonb not null,
      threshold jsonb not null,
      contributing_txn_ids uuid[] not null,
      points integer not null check (points between 0 and 100),
      floor text check (floor in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      policy text not null check (policy in ('ALWAYS', 'BY_SCORE')),
      primary key (evaluation_id, rule_version_id)
    );
  `.execute(db);
  await sql`
    create table alerts (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid not null references customers (id),
      status text not null default 'NEW' check (status in ('NEW', 'IN_REVIEW', 'PENDING_APPROVAL', 'CLOSED')),
      level text not null check (level in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      score integer not null check (score between 0 and 100),
      rule_codes text[] not null,
      assignee_id uuid references users (id),
      disposition text check (disposition in ('FALSE_POSITIVE', 'INCONCLUSIVE', 'CONFIRMED_SIMULATED')),
      rationale text,
      previous_alert_id uuid references alerts (id),
      created_at timestamptz not null default clock_timestamp(),
      last_activity_at timestamptz not null default clock_timestamp(),
      closed_at timestamptz,
      version integer not null default 1
    );

    create index alerts_queue_idx on alerts (status, score desc, created_at, id);
    create index alerts_customer_idx on alerts (customer_id, last_activity_at desc, id);
    create index alerts_assignee_idx on alerts (assignee_id, status);

    create table alert_evaluations (
      alert_id uuid not null references alerts (id),
      evaluation_id uuid not null unique references evaluations (id),
      primary key (alert_id, evaluation_id)
    );

    create table approvals (
      id uuid primary key default gen_random_uuid(),
      kind text not null check (kind in ('ALERT_DISPOSITION', 'ACCOUNT_RESTRICTION', 'CASE_CLOSURE', 'RULE_ACTIVATION', 'RISK_OVERRIDE')),
      resource_id uuid not null,
      requested_by uuid not null references users (id),
      decided_by uuid references users (id),
      status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'RETURNED', 'CANCELLED')),
      payload jsonb not null,
      reason text not null,
      decision_reason text,
      created_at timestamptz not null default clock_timestamp(),
      decided_at timestamptz,
      version integer not null default 1,
      check (decided_by is null or decided_by <> requested_by)
    );

    create unique index approvals_pending_idx on approvals (kind, resource_id) where status = 'PENDING';
    create index approvals_queue_idx on approvals (status, created_at, id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop table approvals, alert_evaluations, alerts, evaluation_results, evaluations,
      customer_risk_history, aml_rule_versions, aml_rules
  `.execute(db);
}
