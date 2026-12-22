import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const highValue = 100_000_001;

beforeEach(resetDb);
afterAll(() => db.destroy());

async function setup() {
  const customer = await createUser('CUSTOMER');
  const { id: customerId } = await db
    .insertInto('customers')
    .values({
      user_id: customer.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 100_000_000,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: accountId } = await db
    .insertInto('accounts')
    .values({
      customer_id: customerId,
      type: 'SAVINGS',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  async function deposit() {
    return request(app)
      .post('/api/v1/cash-transactions')
      .set(teller.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ accountId, kind: 'DEPOSIT', amountPaise: highValue, reference: randomUUID() })
      .expect(201);
  }
  return { customer, teller, customerId, deposit };
}

it('evaluates a posted task once and explains a high severity alert with the stored rule version', async () => {
  const { deposit, customerId, teller } = await setup();
  const response = await deposit();
  expect(await db.selectFrom('evaluations').select('id').execute()).toEqual([]);
  const results = await Promise.all([processEvaluationTask(db), processEvaluationTask(db)]);
  expect(results.filter((result) => result?.status === 'DONE')).toHaveLength(1);
  const evaluation = await db.selectFrom('evaluations').selectAll().executeTakeFirstOrThrow();
  expect(evaluation).toMatchObject({
    transaction_id: response.body.transactionId,
    customer_id: customerId,
    customer_seq: 1,
    score: 40,
    level: 'HIGH',
    floor: 'HIGH',
    alert_required: true,
  });
  expect(
    await db
      .selectFrom('evaluation_results')
      .selectAll()
      .where('code', '=', 'R01')
      .executeTakeFirstOrThrow(),
  ).toMatchObject({
    evaluation_id: evaluation.id,
    version: 1,
    matched: true,
    points: 40,
    observed: { amountPaise: highValue, excessPaise: 1 },
    contributing_txn_ids: [response.body.transactionId],
  });
  const alert = await db.selectFrom('alerts').selectAll().executeTakeFirstOrThrow();
  expect(alert).toMatchObject({
    customer_id: customerId,
    status: 'NEW',
    score: 40,
    rule_codes: ['R01'],
  });
  const investigator = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const views = await Promise.all(
    Array.from({ length: 6 }, () =>
      request(app).get(`/api/v1/alerts/${alert.id}`).set(investigator.auth).expect(200),
    ),
  );
  for (const { body } of views) {
    expect(body.timeline).toEqual([
      {
        id: response.body.transactionId,
        type: 'DEPOSIT',
        amountPaise: highValue,
        postedAt: response.body.postedAt,
      },
    ]);
    expect(body.timelineTruncated).toBe(false);
    const [evidence] = body.evaluations;
    const rulePoints = body.results
      .filter((result: { matched: boolean }) => result.matched)
      .reduce((sum: number, result: { points: number }) => sum + result.points, 0);
    expect(evidence.rawPoints).toBe(rulePoints + evidence.contextPoints);
  }
  const auditEntries = await db
    .selectFrom('audit_log')
    .select('seq')
    .where('action', '=', 'alert.viewed')
    .where('resource_id', '=', alert.id)
    .execute();
  expect(auditEntries).toHaveLength(6);
  await request(app).get('/api/v1/system/health').set(teller.auth).expect(200, { status: 'ok' });
});

it('deduplicates evidence, cancels a pending disposition, and links a successor after closure', async () => {
  const { deposit } = await setup();
  await deposit();
  await processEvaluationTask(db);
  const alert = await db.selectFrom('alerts').selectAll().executeTakeFirstOrThrow();
  const user = await createUser('INVESTIGATOR');
  await db
    .updateTable('alerts')
    .set({ status: 'PENDING_APPROVAL', assignee_id: user.id })
    .where('id', '=', alert.id)
    .execute();
  await db
    .insertInto('approvals')
    .values({
      kind: 'ALERT_DISPOSITION',
      resource_id: alert.id,
      requested_by: user.id,
      payload: '{"disposition":"INCONCLUSIVE","alertVersion":1}',
      reason: 'Proposed disposition',
    })
    .execute();
  await deposit();
  expect((await processEvaluationTask(db))?.status).toBe('DONE');
  expect(await db.selectFrom('alerts').selectAll().execute()).toEqual([
    expect.objectContaining({ id: alert.id, status: 'IN_REVIEW', version: 2 }),
  ]);
  expect(await db.selectFrom('approvals').select('status').execute()).toEqual([
    { status: 'CANCELLED' },
  ]);
  expect(await db.selectFrom('alert_evaluations').select('alert_id').execute()).toEqual([
    { alert_id: alert.id },
    { alert_id: alert.id },
  ]);

  await db
    .updateTable('alerts')
    .set({ status: 'CLOSED', closed_at: new Date() })
    .where('id', '=', alert.id)
    .execute();
  await deposit();
  expect((await processEvaluationTask(db))?.status).toBe('DONE');
  expect(
    await db
      .selectFrom('alerts')
      .select(['previous_alert_id', 'status'])
      .where('id', '!=', alert.id)
      .executeTakeFirst(),
  ).toEqual({ previous_alert_id: alert.id, status: 'NEW' });
});

it('rolls back failed evaluations, stops after five attempts, and requeues via admin', async () => {
  const { deposit } = await setup();
  await deposit();
  await sql`alter table evaluations add constraint test_evaluation_failure check (score < 0) not valid`.execute(
    db,
  );
  try {
    const now = Date.now();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const result = await processEvaluationTask(db, new Date(now + attempt * 60_000));
      expect(result).toMatchObject({
        attempts: attempt,
        status: attempt === 5 ? 'FAILED' : 'PENDING',
      });
    }
  } finally {
    await sql`alter table evaluations drop constraint test_evaluation_failure`.execute(db);
  }
  expect(await db.selectFrom('evaluations').select('id').execute()).toEqual([]);
  const task = await db.selectFrom('outbox_tasks').select('id').executeTakeFirstOrThrow();
  const admin = await signIn(app, (await createUser('ADMIN')).email);
  const health = await request(app).get('/api/v1/system/health').set(admin.auth).expect(200);
  expect(health.body).toMatchObject({ queueDepth: 0, failed: [{ id: task.id, attempts: 5 }] });
  const retryPath = `/api/v1/system/tasks/${task.id}/retry`;
  await request(app).post(retryPath).set(admin.auth).expect(202);
  await request(app).post(retryPath).set(admin.auth).expect(409);
  expect((await processEvaluationTask(db))?.status).toBe('DONE');
});

it('shows the rating override only after an independent supervisor approves it', async () => {
  const { customerId, teller } = await setup();
  const [investigator, supervisor] = await Promise.all(
    (['INVESTIGATOR', 'SUPERVISOR'] as const).map(async (role) =>
      signIn(app, (await createUser(role)).email),
    ),
  );
  const profile = `/api/v1/customers/${customerId}`;
  await request(app).get(`${profile}/risk`).set(teller!.auth).expect(403);
  const proposed = await request(app)
    .post(`${profile}/risk-override`)
    .set(investigator!.auth)
    .send({ rating: 'HIGH', reason: 'Approved demonstration scenario needs closer monitoring.' })
    .expect(202);
  const pending = await request(app).get(`${profile}/risk`).set(investigator!.auth).expect(200);
  expect(pending.body).toMatchObject({ rating: 'LOW', source: 'COMPUTED' });
  const decision = `/api/v1/approvals/${proposed.body.id}/decision`;
  await request(app)
    .post(decision)
    .set(investigator!.auth)
    .send({ decision: 'APPROVE', version: 1 })
    .expect(403);
  await request(app)
    .post(decision)
    .set(supervisor!.auth)
    .send({ decision: 'APPROVE', version: 1 })
    .expect(200);
  const updated = await request(app).get(`${profile}/risk`).set(investigator!.auth).expect(200);
  expect(updated.body).toMatchObject({ rating: 'HIGH', source: 'OVERRIDE' });
  expect(updated.body.history).toMatchObject([
    { rating: 'HIGH', source: 'OVERRIDE' },
    { rating: 'LOW', source: 'COMPUTED' },
  ]);
});
