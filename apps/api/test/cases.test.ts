import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const path = '/api/v1/cases';
const summary = 'Review related transfers and establish the simulated source of funds.';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function profile() {
  const user = await createUser('CUSTOMER');
  return db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
}

async function staff(role: 'INVESTIGATOR' | 'SUPERVISOR' | 'TELLER' | 'ADMIN') {
  const user = await createUser(role);
  return { id: user.id, ...(await signIn(app, user.email)) };
}

async function reviewAlert(customerId: string, investigatorId: string) {
  return db
    .insertInto('alerts')
    .values({
      customer_id: customerId,
      assignee_id: investigatorId,
      status: 'IN_REVIEW',
      level: 'HIGH',
      score: 75,
      rule_codes: ['R01', 'R02'],
    })
    .returning('id')
    .executeTakeFirstOrThrow();
}

it('groups one customer’s alerts and closes them only after a current supervisor approval', async () => {
  const owner = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const admin = await staff('ADMIN');
  const customer = await profile();
  const otherCustomer = await profile();
  const first = await reviewAlert(customer.id, owner.id);
  const second = await reviewAlert(customer.id, owner.id);
  const extra = await reviewAlert(customer.id, owner.id);
  const outsider = await reviewAlert(otherCustomer.id, owner.id);

  await request(app)
    .post(path)
    .set(owner.auth)
    .send({ alertIds: [first.id, outsider.id], summary })
    .expect(422);
  const creation = await request(app)
    .post(path)
    .set(owner.auth)
    .send({ alertIds: [first.id, second.id], summary })
    .expect(201);
  const caseId = creation.body.id as string;
  const workspace = `${path}/${caseId}`;
  await request(app).get(workspace).set(admin.auth).expect(403);
  await request(app)
    .post(path)
    .set(owner.auth)
    .send({ alertIds: [first.id], summary })
    .expect(409);
  const linked = await request(app)
    .post(`${workspace}/alerts`)
    .set(owner.auth)
    .send({ alertId: extra.id, version: creation.body.version })
    .expect(200);
  const detail = await request(app).get(workspace).set(supervisor.auth).expect(200);
  expect(detail.body.alerts).toHaveLength(3);
  expect(detail.body.alerts.every(({ status }: { status: string }) => status === 'ESCALATED')).toBe(
    true,
  );

  const propose = (version: number) =>
    request(app)
      .post(`${workspace}/closure`)
      .set(owner.auth)
      .send({
        outcome: 'SUSPICIOUS_SIMULATED',
        rationale: 'This synthetic case supports the proposed alert disposition.',
        version,
      })
      .expect(202);
  const firstRequest = await propose(linked.body.version);
  const willDecide = (id: string, decision: 'APPROVE' | 'RETURN') =>
    request(app).post(`/api/v1/approvals/${id}/decision`).set(supervisor.auth).send({
      decision,
      version: 1,
      reason: 'Reviewed the evidence currently attached to the case.',
    });

  await db
    .updateTable('alerts')
    .set((eb) => ({ version: eb('version', '+', 1) }))
    .where('id', '=', first.id)
    .execute();
  await willDecide(firstRequest.body.approvalId, 'APPROVE').expect(409);
  await willDecide(firstRequest.body.approvalId, 'RETURN').expect(200);
  const returned = await request(app).get(workspace).set(owner.auth).expect(200);
  expect(returned.body.case.status).toBe('INVESTIGATING');
  const secondRequest = await propose(returned.body.case.version);
  await willDecide(secondRequest.body.approvalId, 'APPROVE').expect(200);

  const closed = await request(app).get(workspace).set(supervisor.auth).expect(200);
  expect(closed.body.case).toMatchObject({ status: 'CLOSED', outcome: 'SUSPICIOUS_SIMULATED' });
  expect(closed.body.alerts).toHaveLength(3);
  expect(
    closed.body.alerts.every(
      ({ status, disposition }: { status: string; disposition: string }) =>
        status === 'CLOSED' && disposition === 'CONFIRMED_SIMULATED',
    ),
  ).toBe(true);
  await request(app)
    .post(`${workspace}/notes`)
    .set(owner.auth)
    .send({ body: 'Closed case note' })
    .expect(422);
  const rating = await db
    .selectFrom('customer_risk_history')
    .select('rating')
    .where('customer_id', '=', customer.id)
    .orderBy('created_at', 'desc')
    .executeTakeFirstOrThrow();
  expect(rating.rating).toBe('HIGH');
});

it('preserves pinned evidence and exports an escaped simulation report', async () => {
  const owner = await staff('INVESTIGATOR');
  const outsider = await staff('INVESTIGATOR');
  const teller = await staff('TELLER');
  const supervisor = await staff('SUPERVISOR');
  const customer = await profile();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const alert = await reviewAlert(customer.id, owner.id);
  const cash = await request(app)
    .post('/api/v1/cash-transactions')
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ accountId: account.id, kind: 'DEPOSIT', amountPaise: 2000, reference: randomUUID() })
    .expect(201);
  const creation = await request(app)
    .post(path)
    .set(owner.auth)
    .send({ alertIds: [alert.id], summary })
    .expect(201);
  const workspace = `${path}/${creation.body.id}`;
  const snapshot = { sourceType: 'TRANSACTION', sourceId: cash.body.transactionId };
  await request(app).post(`${workspace}/evidence`).set(outsider.auth).send(snapshot).expect(403);
  const pinned = await request(app)
    .post(`${workspace}/evidence`)
    .set(owner.auth)
    .send(snapshot)
    .expect(201);
  expect(pinned.body.sha256).toMatch(/^[a-f0-9]{64}$/);
  await db
    .updateTable('transactions')
    .set({ posted_at: new Date('2026-01-01T01:00:00Z') })
    .where('id', '=', cash.body.transactionId)
    .execute();
  const label = '<script>alert("x")</script>';
  await request(app)
    .post(`${workspace}/notes`)
    .set(supervisor.auth)
    .send({ body: label })
    .expect(201);
  const detail = await request(app).get(workspace).set(supervisor.auth).expect(200);
  expect(detail.body.evidence).toEqual([pinned.body]);
  expect(detail.body.timeline.map(({ kind }: { kind: string }) => kind)).toEqual([
    'CASE_CREATED',
    'EVIDENCE_PINNED',
    'NOTE',
  ]);
  const network = await request(app)
    .post(`${workspace}/evidence`)
    .set(owner.auth)
    .send({
      sourceType: 'NETWORK',
      sourceId: account.id,
      from: '2026-01-01',
      to: '2026-01-02',
      depth: 1,
    })
    .expect(201);
  expect(network.body.snapshot).toMatchObject({
    rootAccountId: account.id,
    depth: 1,
    nodes: [expect.objectContaining({ id: account.id })],
    edges: [],
  });
  const report = await request(app)
    .get(`${workspace}/report`)
    .set(supervisor.auth)
    .expect(200)
    .expect('Content-Type', /text\/html/);
  expect(report.text).toContain('Simulation · For training use only');
  expect(report.text).toContain('Ineligible for regulatory filing');
  expect(report.text).toContain(pinned.body.sha256);
  expect(report.text).toContain('&lt;script&gt;');
  expect(report.text).not.toContain('<script>');
});

it('lets a supervisor group assigned alerts while the investigator retains case ownership', async () => {
  const [owner, other, supervisor] = await Promise.all([
    staff('INVESTIGATOR'),
    staff('INVESTIGATOR'),
    staff('SUPERVISOR'),
  ]);
  const customer = await profile();
  const first = await reviewAlert(customer.id, owner.id);
  const second = await reviewAlert(customer.id, owner.id);
  const unrelatedLead = await reviewAlert(customer.id, other.id);
  await request(app)
    .post(path)
    .set(supervisor.auth)
    .send({ summary, alertIds: [first.id, unrelatedLead.id] })
    .expect(422);
  const created = await request(app)
    .post(path)
    .set(supervisor.auth)
    .send({ summary, alertIds: [first.id, second.id] })
    .expect(201);
  const detail = await request(app).get(`${path}/${created.body.id}`).set(owner.auth).expect(200);
  expect(detail.body.case.ownerId).toBe(owner.id);
  const work = await request(app)
    .get(path)
    .query({ ownerId: owner.id, open: 'true' })
    .set(owner.auth)
    .expect(200);
  expect(work.body.items.map(({ id }: { id: string }) => id)).toEqual([created.body.id]);
});
