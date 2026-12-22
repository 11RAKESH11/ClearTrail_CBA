import { Migrator, type MigrationResult } from 'kysely';
import { customerRisk } from '../monitoring/risk';
import { seedDefaultRules } from '../monitoring/rules';
import type { Db } from './database';
import { migrations } from './migrations';

export async function migrateToLatest(db: Db): Promise<MigrationResult[]> {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  if (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
  await seedDefaultRules(db);
  const missing = await db
    .selectFrom('customers')
    .select('id')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('customer_risk_history')
            .select('id')
            .whereRef('customer_id', '=', 'customers.id'),
        ),
      ),
    )
    .execute();
  const asOf = new Date();
  for (const customer of missing) await customerRisk(db, customer.id, asOf);
  return results ?? [];
}
