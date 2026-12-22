import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table users (
      id uuid primary key default gen_random_uuid(),
      email citext not null unique check (char_length(email) between 3 and 254),
      password_hash text not null,
      full_name text not null check (char_length(full_name) between 2 and 100),
      role text not null check (role in ('CUSTOMER', 'TELLER', 'INVESTIGATOR', 'SUPERVISOR', 'ADMIN')),
      status text not null default 'ACTIVE' check (status in ('ACTIVE', 'DISABLED')),
      must_change_password boolean not null default false,
      failed_count integer not null default 0 check (failed_count >= 0),
      failed_window_started_at timestamptz,
      locked_until timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      version integer not null default 1
    )`.execute(db);
  await sql`create index users_role_status_idx on users (role, status)`.execute(db);

  // One row per refresh token. Rows of one sign-in share family_id; expires_at is the
  // absolute end of that sign-in and is copied on every rotation.
  await sql`
    create table sessions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references users (id),
      family_id uuid not null,
      token_hash text not null unique,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      revoked_at timestamptz,
      revoke_reason text check (
        revoke_reason in ('ROTATED', 'LOGOUT', 'REUSE', 'DISABLED', 'PASSWORD_CHANGE')
      )
    )`.execute(db);
  await sql`create index sessions_family_idx on sessions (family_id)`.execute(db);
  await sql`create index sessions_user_idx on sessions (user_id)`.execute(db);

  await sql`
    create table customers (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null unique references users (id),
      phone text not null check (phone ~ '^[0-9]{10}$'),
      occupation_code text not null,
      declared_monthly_turnover_paise bigint not null check (declared_monthly_turnover_paise >= 0),
      kyc_status text not null default 'DECLARED' check (kyc_status in ('DECLARED')),
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index customers_phone_idx on customers (phone)`.execute(db);

  // Hash chaining and an insert-only database role are added in layer 2.
  await sql`
    create table audit_log (
      seq bigserial primary key,
      created_at timestamptz not null default now(),
      actor_id uuid references users (id),
      action text not null,
      resource_type text not null,
      resource_id text,
      metadata jsonb not null default '{}',
      request_id text
    )`.execute(db);
  await sql`create index audit_log_actor_idx on audit_log (actor_id, seq)`.execute(db);
  await sql`create index audit_log_resource_idx on audit_log (resource_type, resource_id)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table audit_log, customers, sessions, users`.execute(db);
}
