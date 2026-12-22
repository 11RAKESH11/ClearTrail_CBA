import { sql } from 'kysely';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { FEATURE_VERSION } from '../src/ml/daily-features';
import { DataQualityError, hasNewWork, runPipeline } from '../src/ml/pipeline';
import { MODEL_VERSION } from '../src/ml/model-version';
import { createUser, db, resetDb } from './helpers';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Noon in India on 1 March 2026. */
const NOON = Date.UTC(2026, 2, 1, 6, 30);

beforeEach(async () => {
  await resetDb();
  await sql`truncate pipeline_runs cascade`.execute(db);
});
afterAll(() => db.destroy());

async function customer() {
  const user = await createUser('CUSTOMER');
  const { id } = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 5_000_000,
      created_at: new Date(NOON - 30 * DAY),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: accountId } = await db
    .insertInto('accounts')
    .values({ customer_id: id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, accountId, userId: user.id };
}

/** Posts a cash deposit at a chosen past time, updating the same records as the bank does. */
async function deposit(owner: Awaited<ReturnType<typeof customer>>, at: number, amount: number) {
  await db.transaction().execute(async (trx) => {
    const cash = await trx
      .selectFrom('accounts')
      .select('id')
      .where('number', '=', 'INTERNAL_CASH')
      .executeTakeFirstOrThrow();
    const { id } = await trx
      .insertInto('transactions')
      .values({
        type: 'DEPOSIT',
        channel: 'CASH',
        amount_paise: amount,
        source_account_id: cash.id,
        target_account_id: owner.accountId,
        initiated_by: owner.userId,
        reference: `TEST-${Math.random().toString(36).slice(2)}`,
        posted_at: new Date(at),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { transaction_seq: sequence } = await trx
      .updateTable('customers')
      .set((eb) => ({ transaction_seq: eb('transaction_seq', '+', 1) }))
      .where('id', '=', owner.id)
      .returning('transaction_seq')
      .executeTakeFirstOrThrow();
    await trx
      .updateTable('accounts')
      .set((eb) => ({ balance_paise: eb('balance_paise', '+', amount) }))
      .where('id', '=', owner.accountId)
      .execute();
    await trx
      .insertInto('outbox_tasks')
      .values({ transaction_id: id, customer_id: owner.id, customer_seq: sequence })
      .execute();
  });
}

const saved = () =>
  db
    .selectFrom('customer_daily_features')
    .select([
      'customer_id',
      sql<string>`day::text`.as('day'),
      'postings',
      'money_in_paise',
      'money_in_7d_paise',
      'through_seq',
    ])
    .orderBy('customer_id')
    .orderBy('day')
    .execute();
const runs = () => db.selectFrom('pipeline_runs').selectAll().orderBy('started_at').execute();

it('saves one row per customer and active day, and records the run', async () => {
  const [first, second] = [await customer(), await customer()];
  await customer();
  await deposit(first, NOON, 1_000);
  await deposit(first, NOON + HOUR, 2_000);
  await deposit(first, NOON + DAY, 4_000);
  await deposit(second, NOON, 500);
  const result = await runPipeline(db);
  expect(result).toMatchObject({ customersRead: 2, postingsRead: 4, rowsWritten: 3 });
  expect(result.checks).toHaveLength(6);
  expect(result.checks.every((check) => check.passed)).toBe(true);
  const rows = (await saved()).filter((row) => row.customer_id === first.id);
  expect(rows).toEqual([
    {
      customer_id: first.id,
      day: '2026-03-01',
      postings: 2,
      money_in_paise: 3_000,
      money_in_7d_paise: 3_000,
      through_seq: 2,
    },
    {
      customer_id: first.id,
      day: '2026-03-02',
      postings: 1,
      money_in_paise: 4_000,
      money_in_7d_paise: 7_000,
      through_seq: 3,
    },
  ]);
  expect(await runs()).toMatchObject([
    { status: 'SUCCEEDED', mode: 'INCREMENTAL', feature_version: FEATURE_VERSION, rows_written: 3 },
  ]);
});

it('reads only customers with new postings and matches a full rebuild', async () => {
  const [first, second] = [await customer(), await customer()];
  await deposit(first, NOON, 1_000);
  await deposit(second, NOON, 500);
  await runPipeline(db);
  expect(await runPipeline(db)).toMatchObject({ customersRead: 0, rowsWritten: 0 });

  // One more posting on a day that was already saved, and one on a new day.
  await deposit(first, NOON + HOUR, 2_000);
  await deposit(first, NOON + DAY, 4_000);
  expect(await runPipeline(db)).toMatchObject({ customersRead: 1, rowsWritten: 2 });
  const incremental = await saved();
  expect(incremental).toHaveLength(3);

  expect(await runPipeline(db, { full: true })).toMatchObject({ customersRead: 2, rowsWritten: 3 });
  expect(await saved()).toEqual(incremental);
});

it('scores each saved row once, and again when its day changes', async () => {
  const scores = () =>
    db.selectFrom('anomaly_scores').selectAll().orderBy('customer_id').orderBy('day').execute();
  const owner = await customer();
  await deposit(owner, NOON, 1_000);
  expect(await hasNewWork(db)).toBe(true);
  expect(await runPipeline(db)).toMatchObject({ rowsScored: 1 });
  expect(await hasNewWork(db)).toBe(false);
  const [first] = await scores();
  expect(first).toMatchObject({ customer_id: owner.id, model_version: MODEL_VERSION });

  await deposit(owner, NOON + HOUR, 400_000_000);
  expect(await runPipeline(db)).toMatchObject({ rowsScored: 1 });
  const rows = await scores();
  expect(rows).toHaveLength(1);
  expect(rows[0]!.score).toBeGreaterThan(first!.score);

  await db.deleteFrom('anomaly_scores').execute();
  expect(await hasNewWork(db)).toBe(true);
  expect(await runPipeline(db)).toMatchObject({ customersRead: 0, rowsScored: 1 });
});

it('saves nothing when the rows do not match the account balances', async () => {
  const owner = await customer();
  await deposit(owner, NOON, 1_000);
  await runPipeline(db);
  const before = await saved();
  await deposit(owner, NOON + DAY, 2_000);
  await db
    .updateTable('accounts')
    .set({ balance_paise: 9_999 })
    .where('id', '=', owner.accountId)
    .execute();
  const error = await runPipeline(db).catch((err: unknown) => err);
  expect(error).toBeInstanceOf(DataQualityError);
  expect((error as DataQualityError).checks.filter((check) => !check.passed)).toEqual([
    expect.objectContaining({ name: 'balances_match' }),
  ]);
  expect(await saved()).toEqual(before);
  expect((await runs()).at(-1)).toMatchObject({
    status: 'FAILED',
    error: 'Data checks failed: balances_match.',
    rows_written: 0,
  });
});

it('stops on a missing posting or a future date', async () => {
  const [gap, future] = [await customer(), await customer()];
  await deposit(gap, NOON, 1_000);
  await db.updateTable('customers').set({ transaction_seq: 2 }).where('id', '=', gap.id).execute();
  await deposit(future, Date.now() + 2 * DAY, 1_000);
  const error = (await runPipeline(db).catch((err: unknown) => err)) as DataQualityError;
  const failed = error.checks.filter((check) => !check.passed).map((check) => check.name);
  expect(failed).toEqual(expect.arrayContaining(['no_missing_postings', 'no_future_dates']));
  expect(await saved()).toEqual([]);
});

it('refuses to run twice at once and closes a run that was interrupted', async () => {
  await db.insertInto('pipeline_runs').values({ feature_version: 'x', mode: 'FULL' }).execute();
  const results = await Promise.allSettled([runPipeline(db), runPipeline(db)]);
  // Both may finish if one ends before the other starts, but they never overlap.
  for (const result of results) {
    if (result.status === 'rejected') {
      expect(String(result.reason)).toContain('already running');
    }
  }
  expect((await runs())[0]).toMatchObject({
    status: 'FAILED',
    error: 'The run stopped before finishing.',
  });

  await db.connection().execute(async (other) => {
    await sql`select pg_advisory_lock(7314001)`.execute(other);
    await expect(runPipeline(db)).rejects.toThrow('already running');
    await sql`select pg_advisory_unlock(7314001)`.execute(other);
  });
  await expect(runPipeline(db)).resolves.toMatchObject({ rowsWritten: 0 });
});

it('never changes alerts, evaluations, balances or transactions', async () => {
  const owner = await customer();
  await deposit(owner, NOON, 1_000);
  const snapshot = async () =>
    Promise.all(
      (
        ['transactions', 'accounts', 'customers', 'outbox_tasks', 'evaluations', 'alerts'] as const
      ).map((table) => db.selectFrom(table).selectAll().orderBy('id').execute()),
    );
  const before = await snapshot();
  await runPipeline(db, { full: true });
  expect(await snapshot()).toEqual(before);
});
