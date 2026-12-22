import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { writeAudit } from '../src/audit/audit';
import { processBacktest } from '../src/monitoring/backtests';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
beforeEach(resetDb);
afterAll(() => db.destroy());

it('filters and pages audit events with request references for supervisors only', async () => {
  const supervisor = await createUser('SUPERVISOR');
  const investigator = await createUser('INVESTIGATOR');
  const [supervisorSession, investigatorSession] = await Promise.all([
    signIn(app, supervisor.email),
    signIn(app, investigator.email),
  ]);
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
  for (const requestId of ['req-first', 'req-second']) {
    await writeAudit(db, {
      actorId: supervisor.id,
      action: 'report.created',
      resourceType: 'case',
      resourceId: 'simulated-case',
      requestId,
      metadata: { synthetic: true },
    });
  }
  const filter = {
    actor: supervisor.id,
    action: 'report.created',
    resource: 'case',
    from: date,
    to: date,
    page: 2,
    pageSize: 1,
    order: 'asc',
  };
  const path = '/api/v1/audit-events';
  await request(app).get(path).set(investigatorSession.auth).query(filter).expect(403);
  const output = await request(app).get(path).set(supervisorSession.auth).query(filter).expect(200);
  expect(output.body).toMatchObject({
    total: 2,
    items: [
      { requestId: 'req-second', resourceId: 'simulated-case', metadata: { synthetic: true } },
    ],
  });
});

it('verifies history against an exported checkpoint and identifies a tampered row', async () => {
  const supervisor = await signIn(app, (await createUser('SUPERVISOR')).email);
  const admin = await signIn(app, (await createUser('ADMIN')).email);
  const endpoint = '/api/v1/audit/verify';
  const clean = await request(app).post(endpoint).set(supervisor.auth).send({}).expect(200);
  expect(clean.body).toMatchObject({
    valid: true,
    firstBadSeq: null,
    head: { hash: expect.stringMatching(/^[a-f0-9]{64}$/) },
  });
  await request(app).post(endpoint).set(admin.auth).send({}).expect(403);
  const verified = await request(app)
    .post(endpoint)
    .set(supervisor.auth)
    .send({ expectedHeadHash: clean.body.head.hash })
    .expect(200);
  expect(verified.body.valid).toBe(true);
  const first = await db
    .selectFrom('audit_log')
    .select('seq')
    .orderBy('chain_position')
    .executeTakeFirstOrThrow();
  await expect(
    db.updateTable('audit_log').set({ action: 'modified' }).where('seq', '=', first.seq).execute(),
  ).rejects.toMatchObject({ code: '42501' });
  await db.transaction().execute(async (trx) => {
    await sql`alter table audit_log disable trigger audit_append_only`.execute(trx);
    await trx
      .updateTable('audit_log')
      .set({ action: 'modified' })
      .where('seq', '=', first.seq)
      .execute();
    await sql`alter table audit_log enable trigger audit_append_only`.execute(trx);
  });
  const altered = await request(app).post(endpoint).set(supervisor.auth).send({}).expect(200);
  expect(altered.body).toMatchObject({ valid: false, firstBadSeq: first.seq });
});

it('compares a draft to active rules without modifying customer, alert or evaluation state', async () => {
  const admin = await signIn(app, (await createUser('ADMIN')).email);
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const customer = await createUser('CUSTOMER');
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
    .values({
      customer_id: profile.id,
      type: 'SAVINGS',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const receipt = await request(app)
    .post('/api/v1/cash-transactions')
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: account.id,
      kind: 'DEPOSIT',
      amountPaise: 100_000_001,
      reference: 'LAB-REF',
    })
    .expect(201);
  const rule = await db
    .selectFrom('aml_rules')
    .select('id')
    .where('code', '=', 'R01')
    .executeTakeFirstOrThrow();
  const active = await db
    .selectFrom('aml_rule_versions')
    .selectAll()
    .where('rule_id', '=', rule.id)
    .where('status', '=', 'ACTIVE')
    .executeTakeFirstOrThrow();
  const draft = await request(app)
    .post(`/api/v1/rules/${rule.id}/versions`)
    .set(admin.auth)
    .send({
      baseVersion: active.version,
      params: active.params,
      points: active.points,
      floor: active.floor,
      policy: active.policy,
      enabled: false,
    })
    .expect(201);
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
    new Date(receipt.body.postedAt),
  );
  const backtest = await request(app)
    .post('/api/v1/backtests')
    .set(admin.auth)
    .send({
      from: date,
      to: date,
      versionIds: [draft.body.id],
    })
    .expect(202);
  await request(app)
    .post('/api/v1/cash-transactions')
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: account.id,
      kind: 'DEPOSIT',
      amountPaise: 100_000_001,
      reference: 'LAB-LATER',
    })
    .expect(201);
  expect(await processBacktest(db)).toEqual({ id: backtest.body.id, status: 'DONE' });
  const result = await request(app)
    .get(`/api/v1/backtests/${backtest.body.id}`)
    .set(admin.auth)
    .expect(200);
  expect(result.body.summary).toMatchObject({
    transactions: 1,
    evaluated: 1,
    added: 0,
    removed: 1,
    unchanged: 0,
  });
  expect(await db.selectFrom('alerts').select('id').execute()).toEqual([]);
  expect(await db.selectFrom('evaluations').select('id').execute()).toEqual([]);
  expect(await db.selectFrom('customer_risk_history').select('id').execute()).toEqual([]);
  expect(
    await db
      .selectFrom('aml_rule_versions')
      .select('status')
      .where('id', '=', draft.body.id)
      .executeTakeFirst(),
  ).toEqual({ status: 'DRAFT' });
});

it('detects a deleted tail against an external checkpoint even when the remaining chain is valid', async () => {
  const supervisor = await signIn(app, (await createUser('SUPERVISOR')).email);
  await signIn(app, (await createUser('ADMIN')).email);
  const endpoint = '/api/v1/audit/verify';
  const checkpoint = await request(app).post(endpoint).set(supervisor.auth).send({}).expect(200);
  const { hash, seq } = checkpoint.body.head;
  const { chain_position: position } = await db
    .selectFrom('audit_log')
    .select('chain_position')
    .where('seq', '=', seq)
    .executeTakeFirstOrThrow();
  await db.transaction().execute(async (trx) => {
    await sql`alter table audit_log disable trigger audit_append_only`.execute(trx);
    await trx.deleteFrom('audit_log').where('chain_position', '>=', position).execute();
    await sql`alter table audit_log enable trigger audit_append_only`.execute(trx);
  });
  const verified = await request(app)
    .post(endpoint)
    .set(supervisor.auth)
    .send({ expectedHeadHash: hash })
    .expect(200);
  expect(verified.body).toMatchObject({ valid: false, firstBadSeq: null, checkpointMissing: true });
});
