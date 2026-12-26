import { parseArgs } from 'node:util';
import { sql } from 'kysely';
import { createApp, settingsFromConfig } from '../app';
import { hashPassword } from '../auth/passwords';
import { loadConfig } from '../config';
import { createDb, type Db } from '../db/database';
import { migrateToLatest } from '../db/migrate';
import { runPipeline } from '../ml/pipeline';
import { createLogger } from '../logger';
import { seedDefaultRules } from '../monitoring/rules';
import { createBank } from './bank';
import { startDemoClock } from './clock';
import { openOffice } from './office';
import { signInEmails, STAFF, type StaffKey } from './people';
import { planStory } from './story';

/**
 * Builds a complete demonstration database beside the current one. With --replace, the finished
 * database takes over the configured name and the old one is kept with the suffix "_previous".
 * A failed build leaves the current database untouched.
 */
const { values } = parseArgs({ options: { replace: { type: 'boolean', default: false } } });
const config = loadConfig();
if (config.NODE_ENV === 'production' || !config.DEMO_PASSWORD) {
  throw new Error('Demonstration data requires a non-production environment and DEMO_PASSWORD.');
}
const password = config.DEMO_PASSWORD;
const address = (database: string) => {
  const url = new URL(config.DATABASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
};
const live = decodeURIComponent(new URL(config.DATABASE_URL).pathname.slice(1));
const next = `${live}_next`;
const previous = `${live}_previous`;

async function build(db: Db) {
  await migrateToLatest(db);
  const clock = await startDemoClock(db);
  try {
    const finish = clock.now();
    const bank = createBank(db, clock, await hashPassword(password), signInEmails(config));
    await clock.set(finish - 430 * 86_400_000);
    // Default rules are dated from the start of the demonstration bank.
    await db.deleteFrom('aml_rule_versions').execute();
    await seedDefaultRules(db);
    for (const key of Object.keys(STAFF) as StaffKey[]) await bank.addStaff(key);

    const app = createApp({
      db,
      logger: createLogger('silent', false),
      settings: { ...settingsFromConfig(config), loginIpLimit: 100_000 },
    });
    const office = await openOffice(app, db, clock, bank, password);
    try {
      for (const step of planStory(db, bank, office, finish)) {
        await clock.set(Math.max(step.at, clock.now()));
        await step.run();
      }
      if (clock.now() > finish) throw new Error('The demonstration ran past the current time.');
      await clock.set(finish);
      await bank.checkBooks();
      await office.checkAudit();
    } finally {
      await office.close();
    }
    await db.deleteFrom('sessions').execute();
  } finally {
    await clock.stop();
  }
  await runPipeline(db);
}

/** Keeps the latest imported detection scorecard available in Rule lab. */
async function copyCoverage(from: Db, to: Db) {
  const { rows } = await sql<{ present: boolean }>`
    select to_regclass('public.coverage_runs') is not null as present`.execute(from);
  if (!rows[0]?.present) return;
  const run = await from
    .selectFrom('coverage_runs')
    .select(['label_hash', 'generator_version', 'scorecard', 'created_at'])
    .orderBy('created_at', 'desc')
    .executeTakeFirst();
  if (!run) return;
  await to
    .insertInto('coverage_runs')
    .values({ ...run, scorecard: JSON.stringify(run.scorecard) })
    .execute();
}

const started = performance.now();
const admin = createDb(address('postgres'));
try {
  if (values.replace) await requireNoConnections();
  await sql`drop database if exists ${sql.id(next)}`.execute(admin);
  await sql`create database ${sql.id(next)}`.execute(admin);
  const target = createDb(address(next));
  try {
    await build(target);
    const current = createDb(config.DATABASE_URL);
    try {
      await copyCoverage(current, target);
    } finally {
      await current.destroy();
    }
  } finally {
    await target.destroy();
  }
  if (values.replace) {
    await requireNoConnections();
    await sql`drop database if exists ${sql.id(previous)}`.execute(admin);
    await sql`alter database ${sql.id(live)} rename to ${sql.id(previous)}`.execute(admin);
    await sql`alter database ${sql.id(next)} rename to ${sql.id(live)}`.execute(admin);
  }
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(
    values.replace
      ? `Demonstration data is ready in ${live} (${seconds}s). The old data is in ${previous}.`
      : `Built and checked ${next} (${seconds}s). Add --replace to use it.`,
  );
} finally {
  await admin.destroy();
}

async function requireNoConnections() {
  const { rows } = await sql<{ total: number }>`
    select count(*) as total from pg_stat_activity where datname = ${live}`.execute(admin);
  if (rows[0]?.total) {
    throw new Error('Stop the API and worker first. The database is still in use.');
  }
}
