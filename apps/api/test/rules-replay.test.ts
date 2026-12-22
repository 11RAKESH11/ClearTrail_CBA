import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { processBacktest } from '../src/monitoring/backtests';
import { auditActions, buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
beforeEach(resetDb);
afterAll(() => db.destroy());

it('enforces rule version maker-checker and replays the original configuration after activation', async () => {
  const [author, supervisor, teller, customer] = await Promise.all([
    createUser('ADMIN'),
    createUser('SUPERVISOR'),
    createUser('TELLER'),
    createUser('CUSTOMER'),
  ]);
  const [admin, checker, counter, owner] = await Promise.all([
    signIn(app, author.email),
    signIn(app, supervisor.email),
    signIn(app, teller.email),
    signIn(app, customer.email),
  ]);
  const profile = await db
    .insertInto('customers')
    .values({
      user_id: customer.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 100_000_000,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: profile.id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const deposit = () =>
    request(app)
      .post('/api/v1/cash-transactions')
      .set(counter.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        accountId: account.id,
        kind: 'DEPOSIT',
        amountPaise: 100_000_001,
        reference: randomUUID(),
      })
      .expect(201);

  await deposit();
  expect((await processEvaluationTask(db))?.status).toBe('DONE');
  const alert = await db.selectFrom('alerts').select('id').executeTakeFirstOrThrow();
  const replayPath = `/api/v1/alerts/${alert.id}/replay`;
  await request(app).get(replayPath).set(owner.auth).expect(403);
  await request(app).get('/api/v1/rules').set(owner.auth).expect(403);
  const catalogue = await request(app).get('/api/v1/rules').set(admin.auth).expect(200);
  const rule = catalogue.body.rules.find((item: { code: string }) => item.code === 'R01');
  const versionPath = `/api/v1/rules/${rule.id}/versions`;
  const settings = {
    params: { amountThresholdPaise: 100_000_000 },
    points: 40,
    floor: 'HIGH',
    policy: 'ALWAYS',
    enabled: false,
    baseVersion: 1,
  };
  await request(app).post(versionPath).set(checker.auth).send(settings).expect(403);
  await request(app)
    .post(versionPath)
    .set(admin.auth)
    .send({ ...settings, params: { amountThresholdPaise: -1 } })
    .expect(400);
  const created = await request(app).post(versionPath).set(admin.auth).send(settings).expect(201);
  expect(created.body).toMatchObject({
    version: 2,
    enabled: false,
    status: 'DRAFT',
    baseVersion: 1,
  });
  const stale = await request(app).post(versionPath).set(admin.auth).send(settings).expect(201);
  const submitPath = `/api/v1/rule-versions/${created.body.id}/submit`;
  const early = await request(app).post(submitPath).set(admin.auth).expect(409);
  expect(early.body.error.code).toBe('BACKTEST_REQUIRED');
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const comparison = await request(app)
    .post('/api/v1/backtests')
    .set(admin.auth)
    .send({ from: day, to: day, versionIds: [created.body.id] })
    .expect(202);
  expect(await processBacktest(db)).toEqual({ id: comparison.body.id, status: 'DONE' });
  const submitted = await request(app).post(submitPath).set(admin.auth).expect(202);
  await request(app).post(submitPath).set(admin.auth).expect(409);
  const decisionPath = `/api/v1/approvals/${submitted.body.id}/decision`;
  const decision = { decision: 'APPROVE', version: submitted.body.version };

  // The author cannot approve their own version even if their role changes before the decision.
  await db.updateTable('users').set({ role: 'SUPERVISOR' }).where('id', '=', author.id).execute();
  await request(app).post(decisionPath).set(admin.auth).send(decision).expect(403);
  await db.updateTable('users').set({ role: 'ADMIN' }).where('id', '=', author.id).execute();
  await request(app).post(decisionPath).set(checker.auth).send(decision).expect(200);
  await request(app)
    .post(`/api/v1/rule-versions/${stale.body.id}/submit`)
    .set(admin.auth)
    .expect(409);

  const versions = await request(app).get(versionPath).set(checker.auth).expect(200);
  expect(versions.body.versions).toEqual([
    expect.objectContaining({ version: 3, status: 'DRAFT' }),
    expect.objectContaining({ version: 2, status: 'ACTIVE', approverId: supervisor.id }),
    expect.objectContaining({ version: 1, status: 'RETIRED' }),
  ]);
  await expect(
    db
      .updateTable('aml_rule_versions')
      .set({ points: 99 })
      .where('id', '=', created.body.id)
      .execute(),
  ).rejects.toMatchObject({ code: '23514' });

  await deposit();
  expect((await processEvaluationTask(db))?.status).toBe('DONE');
  const evaluations = await db
    .selectFrom('evaluations')
    .select(['id', 'score'])
    .orderBy('customer_seq')
    .execute();
  expect(evaluations.map(({ score }) => score)).toEqual([40, 0]);
  const matching = await request(app).get(replayPath).set(checker.auth).expect(200);
  expect(matching.body).toMatchObject({ match: true, differences: [] });
  expect(matching.body.evaluations).toHaveLength(1);

  const original = evaluations[0]!;
  await db.updateTable('evaluations').set({ score: 41 }).where('id', '=', original.id).execute();
  const mismatch = await request(app)
    .get(`${replayPath}?evaluationId=${original.id}`)
    .set(checker.auth)
    .expect(200);
  expect(mismatch.body).toMatchObject({
    match: false,
    differences: [{ evaluationId: original.id, field: 'score', stored: 41, replayed: 40 }],
  });
  expect(await auditActions()).toContain('evaluation.replay_mismatch');
  expect(
    await db
      .selectFrom('evaluations')
      .select('score')
      .where('id', '=', original.id)
      .executeTakeFirst(),
  ).toEqual({ score: 41 });
}, 15_000);
