import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // One row per person who uses two-step sign-in, or is setting it up. The secret is shared with
  // the app on their phone. It is encrypted with a key that is not in the database.
  await sql`
    create table two_step_sign_in (
      user_id uuid primary key references users (id),
      secret text not null,
      confirmed_at timestamptz,
      last_step bigint,
      wrong_codes integer not null default 0 check (wrong_codes >= 0),
      recovery_hashes text[] not null default '{}',
      created_at timestamptz not null default now(),
      check ((confirmed_at is null) = (last_step is null))
    );

    create table sign_in_policy (
      only_row boolean primary key default true check (only_row),
      staff_two_step boolean not null default false
    );
    insert into sign_in_policy default values;

    alter table sessions
      drop constraint sessions_revoke_reason_check,
      add constraint sessions_revoke_reason_check check (
        revoke_reason in ('ROTATED', 'LOGOUT', 'REUSE', 'DISABLED', 'PASSWORD_CHANGE', 'TWO_STEP')
      );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    update sessions set revoke_reason = 'LOGOUT' where revoke_reason = 'TWO_STEP';
    alter table sessions
      drop constraint sessions_revoke_reason_check,
      add constraint sessions_revoke_reason_check check (
        revoke_reason in ('ROTATED', 'LOGOUT', 'REUSE', 'DISABLED', 'PASSWORD_CHANGE')
      );
    drop table sign_in_policy, two_step_sign_in;
  `.execute(db);
}
