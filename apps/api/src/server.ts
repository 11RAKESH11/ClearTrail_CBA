import { createApp, settingsFromConfig } from './app';
import { loadConfig } from './config';
import { createDb } from './db/database';
import { createLogger } from './logger';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
const db = createDb(config.DATABASE_URL);

const server = createApp({ db, logger, settings: settingsFromConfig(config) }).listen(
  config.API_PORT,
  () => {
    logger.info({ port: config.API_PORT }, 'API listening');
  },
);

function shutdown(signal: string) {
  logger.info({ signal }, 'API shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(() => {
    void db.destroy().then(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
