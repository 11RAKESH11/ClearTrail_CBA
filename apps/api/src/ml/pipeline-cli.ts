import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config';
import { createDb, type PipelineCheck } from '../db/database';
import { DataQualityError, hasNewWork, runPipeline } from './pipeline';

/** Runs once, or with --watch keeps checking for new postings until it is stopped. */
const { values } = parseArgs({
  options: {
    full: { type: 'boolean', default: false },
    watch: { type: 'boolean', default: false },
  },
});
const WATCH_MS = 15_000;
const AFTER_FAILURE_MS = 10 * 60_000;
const db = createDb(loadConfig().DATABASE_URL);

function print(checks: PipelineCheck[]) {
  for (const { passed, name, detail } of checks) {
    console.log(`  ${passed ? 'PASS' : 'FAIL'}  ${name.replaceAll('_', ' ')}. ${detail}`);
  }
}

function explain(err: unknown) {
  // A refused database connection has a code but an empty message.
  const { message, code } = (err ?? {}) as { message?: string; code?: string };
  console.error(message || code || 'The pipeline failed.');
  if (err instanceof DataQualityError) print(err.checks);
  console.error('Nothing from this run was saved.');
}

async function runOnce() {
  const started = performance.now();
  const result = await runPipeline(db, { full: values.full });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`Pipeline finished in ${seconds}s.`);
  console.log(`  Customers read  ${result.customersRead}`);
  console.log(`  Postings read   ${result.postingsRead}`);
  console.log(`  Rows saved      ${result.rowsWritten}`);
  console.log(`  Rows scored     ${result.rowsScored}`);
  console.log(`  Rings found     ${result.ringsFound}`);
  print(result.checks);
}

async function watch() {
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop.abort());
  console.log('Watching for new postings to score and check for fraud rings.');
  while (!stop.signal.aborted) {
    let pause = WATCH_MS;
    try {
      if (await hasNewWork(db)) {
        const { rowsScored, ringsFound } = await runPipeline(db);
        console.log(`Scored ${rowsScored} customer days. Possible fraud rings: ${ringsFound}.`);
      }
    } catch (err) {
      // Banking, rules and alerts do not depend on this process, so report it and carry on.
      explain(err);
      pause = AFTER_FAILURE_MS;
    }
    await sleep(pause, undefined, { signal: stop.signal }).catch(() => undefined);
  }
}

try {
  await (values.watch ? watch() : runOnce());
} catch (err) {
  explain(err);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
