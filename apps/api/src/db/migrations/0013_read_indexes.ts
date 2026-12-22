import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create index ledger_entries_account_idx on ledger_entries (account_id, transaction_id);
    create index transactions_network_source_idx on transactions (source_account_id, posted_at)
      where type = 'TRANSFER';
    create index transactions_network_target_idx on transactions (target_account_id, posted_at)
      where type = 'TRANSFER';
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop index transactions_network_target_idx, transactions_network_source_idx, ledger_entries_account_idx
  `.execute(db);
}
