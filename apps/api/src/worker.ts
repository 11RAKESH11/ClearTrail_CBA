import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from './config';
import { createDb } from './db/database';
import { createLogger } from './logger';
import { processBacktest } from './monitoring/backtests';
import { customerRisk } from './monitoring/risk';
import { processEvaluationTask } from './monitoring/tasks';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
const db = createDb(config.DATABASE_URL);
let stopping = false;

async function run() {
  logger.info({ pollMs: config.WORKER_POLL_MS }, 'Worker started');
  while (!stopping) {
    try {
      const started = Date.now();
      const result = await processEvaluationTask(db);
      if (!result) {
        await sleep(config.WORKER_POLL_MS);
      } else if (result.status === 'DONE') {
        logger.info({ ...result, durationMs: Date.now() - started }, 'Evaluation complete');
      } else {
        logger.warn({ ...result, durationMs: Date.now() - started }, 'Evaluation failed');
      }
    } catch (err) {
      logger.error({ errorClass: err instanceof Error ? err.name : 'Error' }, 'Worker poll failed');
      await sleep(config.WORKER_POLL_MS);
    }
  }
  logger.info('Worker stopped');
}

async function runBacktests() {
  while (!stopping) {
    try {
      const result = await processBacktest(db);
      if (result) logger.info(result, 'Backtest finished');
      else await sleep(config.WORKER_POLL_MS);
    } catch (err) {
      logger.error(
        { errorClass: err instanceof Error ? err.name : 'Error' },
        'Backtest poll failed',
      );
      await sleep(config.WORKER_POLL_MS);
    }
  }
}

async function maintainRiskAndAudit() {
  let nextRun = 0;
  while (!stopping) {
    if (Date.now() >= nextRun) {
      try {
        const head = await db
          .selectFrom('audit_log')
          .select(['seq', 'entry_hash as hash'])
          .orderBy('chain_position', 'desc')
          .executeTakeFirst();
        logger.info({ head: head ?? null }, 'Daily audit chain checkpoint');
        let afterId: string | undefined;
        const asOf = new Date();
        while (!stopping) {
          let query = db.selectFrom('customers').select('id').orderBy('id').limit(100);
          if (afterId) query = query.where('id', '>', afterId);
          const rows = await query.execute();
          if (!rows.length) break;
          for (const { id } of rows) await customerRisk(db, id, asOf);
          afterId = rows.at(-1)?.id;
        }
        nextRun = Date.now() + 86_400_000;
      } catch (err) {
        logger.error(
          { errorClass: err instanceof Error ? err.name : 'Error' },
          'Daily maintenance failed',
        );
        nextRun = Date.now() + 60_000;
      }
    }
    if (!stopping) await sleep(Math.min(config.WORKER_POLL_MS, 1000));
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

void Promise.all([run(), runBacktests(), maintainRiskAndAudit()]).finally(() => db.destroy());
