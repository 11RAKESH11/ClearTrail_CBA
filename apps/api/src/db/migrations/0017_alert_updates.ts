import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // How far a staff member has read the alert updates, as a position in the audit chain.
  await sql`
    alter table users
      add column alerts_seen_position bigint not null default 0
        check (alerts_seen_position >= 0)
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users drop column alerts_seen_position`.execute(db);
}
