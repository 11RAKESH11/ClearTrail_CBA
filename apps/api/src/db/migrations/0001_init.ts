import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // Case-insensitive text, used for email addresses.
  await sql`create extension if not exists citext`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop extension if exists citext`.execute(db);
}
