import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table alerts drop constraint alerts_status_check;
    alter table alerts add constraint alerts_status_check
      check (status in ('NEW', 'IN_REVIEW', 'PENDING_APPROVAL', 'ESCALATED', 'CLOSED'));
    create sequence case_numbers;
    create table cases (
      id uuid primary key default gen_random_uuid(),
      number text not null unique default 'CT-' || nextval('case_numbers')::text,
      customer_id uuid not null references customers (id),
      status text not null default 'INVESTIGATING' check (status in ('INVESTIGATING', 'PENDING_APPROVAL', 'CLOSED')),
      owner_id uuid not null references users (id),
      summary text not null check (char_length(summary) between 1 and 4000),
      outcome text check (outcome in ('SUSPICIOUS_SIMULATED', 'NOT_SUSPICIOUS', 'INCONCLUSIVE')),
      created_at timestamptz not null default clock_timestamp(),
      updated_at timestamptz not null default clock_timestamp(),
      closed_at timestamptz,
      version integer not null default 1
    );
    create index cases_owner_idx on cases (owner_id, status);
    create index cases_customer_idx on cases (customer_id, status, closed_at desc);

    create table case_alerts (
      case_id uuid not null references cases (id),
      alert_id uuid not null unique references alerts (id),
      primary key (case_id, alert_id)
    );

    create table case_events (
      id uuid primary key default gen_random_uuid(),
      case_id uuid not null references cases (id),
      actor_id uuid references users (id),
      kind text not null,
      body text not null check (char_length(body) between 1 and 4000),
      created_at timestamptz not null default clock_timestamp()
    );
    create index case_events_case_idx on case_events (case_id, created_at, id);

    create table evidence_items (
      id uuid primary key default gen_random_uuid(),
      case_id uuid not null references cases (id),
      source_type text not null,
      source_id uuid not null,
      snapshot jsonb not null,
      sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
      created_by uuid not null references users (id),
      created_at timestamptz not null default clock_timestamp()
    );
    create index evidence_items_case_idx on evidence_items (case_id, created_at, id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table evidence_items, case_events, case_alerts, cases`.execute(db);
  await sql`drop sequence case_numbers`.execute(db);
  await sql`
    update alerts set status = 'IN_REVIEW' where status = 'ESCALATED';
    alter table alerts drop constraint alerts_status_check;
    alter table alerts add constraint alerts_status_check
      check (status in ('NEW', 'IN_REVIEW', 'PENDING_APPROVAL', 'CLOSED'));
  `.execute(db);
}
