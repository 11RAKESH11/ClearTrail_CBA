import { createDb } from '../src/db/database';
import { migrateToLatest } from '../src/db/migrate';
import { testDatabaseUrl } from './test-database';

export default async function setup() {
  const db = createDb(testDatabaseUrl);
  try {
    await migrateToLatest(db);
  } finally {
    await db.destroy();
  }
}
