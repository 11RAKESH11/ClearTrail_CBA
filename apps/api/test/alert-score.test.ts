import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { runPipeline } from '../src/ml/pipeline';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
beforeEach(resetDb);
afterAll(() => db.destroy());

async function openAccount(email: string, declared: number) {
  const user = await createUser('CUSTOMER', { email });
  const { id: customerId } = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: declared,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: accountId } = await db
    .insertInto('accounts')
    .values({ customer_id: customerId, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { customerId, accountId };
}

type Staff = Awaited<ReturnType<typeof signIn>>;
async function cash(teller: Staff, accountId: string, kind: string, amountPaise: number) {
  await request(app)
    .post('/api/v1/cash-transactions')
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ accountId, kind, amountPaise, reference: randomUUID() })
    .expect(201);
}

async function evaluateAll() {
  while (await processEvaluationTask(db));
}

/** TC-ML-01: the same banking day, with the scorer never run or run after every posting. */
async function bankingDay(scorer: boolean) {
  await resetDb();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const first = await openAccount('first@demobank.test', 5_000_000);
  const second = await openAccount('second@demobank.test', 900_000_000);
  const steps = [
    [first, 'DEPOSIT', 110_000_000],
    [first, 'WITHDRAWAL', 95_000_000],
    [second, 'DEPOSIT', 91_000_000],
    [second, 'DEPOSIT', 92_000_000],
    [second, 'DEPOSIT', 93_000_000],
    [first, 'DEPOSIT', 1_000],
  ] as const;
  for (const [{ accountId }, kind, amount] of steps) {
    await cash(teller, accountId, kind, amount);
    if (scorer) await runPipeline(db);
    await evaluateAll();
    if (scorer) await runPipeline(db);
  }
  const [evaluations, results, alerts, accounts, scores] = await Promise.all([
    db
      .selectFrom('evaluations')
      .innerJoin('customers', 'customers.id', 'evaluations.customer_id')
      .innerJoin('users', 'users.id', 'customers.user_id')
      .select([
        'users.email',
        'customer_seq',
        'raw_points',
        'score',
        'context_points',
        'floor',
        'level',
        'alert_required',
      ])
      .orderBy('users.email')
      .orderBy('customer_seq')
      .execute(),
    db
      .selectFrom('evaluation_results')
      .innerJoin('evaluations', 'evaluations.id', 'evaluation_results.evaluation_id')
      .innerJoin('customers', 'customers.id', 'evaluations.customer_id')
      .innerJoin('users', 'users.id', 'customers.user_id')
      .select(['users.email', 'customer_seq', 'code', 'matched', 'evaluation_results.points'])
      .orderBy('users.email')
      .orderBy('customer_seq')
      .orderBy('code')
      .execute(),
    db
      .selectFrom('alerts')
      .innerJoin('customers', 'customers.id', 'alerts.customer_id')
      .innerJoin('users', 'users.id', 'customers.user_id')
      .select(['users.email', 'alerts.status', 'level', 'score', 'rule_codes', 'alerts.version'])
      .orderBy('users.email')
      .execute(),
    db
      .selectFrom('accounts')
      .select(['balance_paise', 'restriction'])
      .orderBy('balance_paise')
      .execute(),
    db.selectFrom('anomaly_scores').select('score').execute(),
  ]);
  return { scores: scores.length, outcome: { evaluations, results, alerts, accounts } };
}

it('gives identical rule results, alerts and accounts with the scorer on and off', async () => {
  const off = await bankingDay(false);
  const on = await bankingDay(true);
  expect(off.scores).toBe(0);
  expect(on.scores).toBe(2);
  expect(off.outcome.alerts).toHaveLength(2);
  expect(on.outcome).toEqual(off.outcome);
  // Two full banking days are posted and evaluated, which takes a few seconds on a busy machine.
}, 30_000);

it('shows the score separately, sorts by it on request and copes when it is missing', async () => {
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const investigator = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const list = async (query = '') =>
    (await request(app).get(`/api/v1/alerts${query}`).set(investigator.auth).expect(200)).body
      .items;
  const calm = await openAccount('calm@demobank.test', 900_000_000);
  const odd = await openAccount('odd@demobank.test', 900_000_000);
  await cash(teller, calm.accountId, 'DEPOSIT', 100_000_001);
  await cash(teller, odd.accountId, 'DEPOSIT', 100_000_001);
  await evaluateAll();

  const before = await list('?sort=unusual');
  expect(before.map((item: { unusualPercentile: unknown }) => item.unusualPercentile)).toEqual([
    null,
    null,
  ]);
  const path = `/api/v1/alerts/${before[0].id}`;
  const missing = await request(app).get(path).set(investigator.auth).expect(200);
  expect(missing.body.alert.unusual).toBeNull();

  // Set known scores, so the order does not depend on the model.
  await runPipeline(db);
  const usual = (await list()).map((item: { customerId: string }) => item.customerId);
  for (const [customerId, score] of [
    [usual[0], 0.4],
    [usual[1], 0.7],
  ] as const) {
    await db
      .updateTable('anomaly_scores')
      .set({ score, percentile: score * 100 })
      .where('customer_id', '=', customerId)
      .execute();
  }
  const customers = (items: { customerId: string }[]) => items.map((item) => item.customerId);
  expect(customers(await list())).toEqual(usual);
  expect(customers(await list('?sort=unusual'))).toEqual(usual.toReversed());
  await db.deleteFrom('anomaly_scores').where('customer_id', '=', usual[1]).execute();
  expect(customers(await list('?sort=unusual'))).toEqual(usual);

  const [scored] = await list('?sort=unusual');
  const detail = await request(app)
    .get(`/api/v1/alerts/${scored.id}`)
    .set(investigator.auth)
    .expect(200);
  expect(detail.body.alert.unusual).toMatchObject({
    percentile: 40,
    modelVersion: 'isolation-forest-1',
    reasons: [{ fact: expect.any(String), typical: expect.any(Number) }, {}, {}],
  });
  await request(app).get('/api/v1/alerts?sort=other').set(investigator.auth).expect(400);
});
