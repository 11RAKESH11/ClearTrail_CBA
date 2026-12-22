import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { createDb } from './database';
import { migrateToLatest } from './migrate';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
const db = createDb(config.DATABASE_URL);

try {
  const results = await migrateToLatest(db);
  for (const r of results) {
    logger.info({ migration: r.migrationName, status: r.status }, 'Migration');
  }
  logger.info(results.length ? 'Migrations applied' : 'Database already up to date');
} catch (err) {
  logger.error({ err }, 'Migration failed');
  process.exitCode = 1;
} finally {
  await db.destroy();
}
