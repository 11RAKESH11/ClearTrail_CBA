import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create index outbox_tasks_ready_idx on outbox_tasks (next_attempt_at, id) where status = 'PENDING';
    create index outbox_tasks_customer_pending_idx on outbox_tasks (customer_id, customer_seq)
      where status = 'PENDING';
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index outbox_tasks_ready_idx, outbox_tasks_customer_pending_idx`.execute(db);
}
