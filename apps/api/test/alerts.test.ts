import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const alertsPath = '/api/v1/alerts';
const approvalsPath = '/api/v1/approvals';
const rationale = 'Reviewed the synthetic transaction and supporting evidence.';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function fixture() {
  const user = await createUser('CUSTOMER');
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { user, customer, account };
}

describe('alert queue and review', () => {
  it('sorts by level and age within tied scores and denies customer and teller access', async () => {
    const { customer, user } = await fixture();
    const reviewer = await createUser('INVESTIGATOR');
    const { auth } = await signIn(app, reviewer.email);
    const created = await db
      .insertInto('alerts')
      .values([
        {
          customer_id: customer.id,
          level: 'HIGH',
          score: 70,
          rule_codes: ['R01'],
          created_at: new Date('2026-01-01T03:00:00Z'),
        },
        {
          customer_id: customer.id,
          level: 'CRITICAL',
          score: 60,
          rule_codes: ['R03'],
          created_at: new Date('2026-01-01T05:00:00Z'),
        },
        {
          customer_id: customer.id,
          level: 'HIGH',
          score: 70,
          rule_codes: ['R01'],
          created_at: new Date('2026-01-01T01:00:00Z'),
        },
      ])
      .returning('id')
      .execute();

    const list = await request(app).get(alertsPath).set(auth).expect(200);
    expect(list.body.items.map(({ id }: { id: string }) => id)).toEqual([
      created[1]?.id,
      created[2]?.id,
      created[0]?.id,
    ]);
    const filtered = await request(app)
      .get(alertsPath)
      .set(auth)
      .query({ rule: 'R01' })
      .expect(200);
    expect(filtered.body.total).toBe(2);
    const { auth: customerAuth } = await signIn(app, user.email);
    const { auth: tellerAuth } = await signIn(app, (await createUser('TELLER')).email);
    await request(app).get(alertsPath).set(customerAuth).expect(403);
    await request(app).get(`${alertsPath}/${created[0]?.id}`).set(tellerAuth).expect(403);
  });

  it('allows only one of two simultaneous claims', async () => {
    const { customer } = await fixture();
    const investigators = await Promise.all([
      createUser('INVESTIGATOR'),
      createUser('INVESTIGATOR'),
    ]);
    const alert = await db
      .insertInto('alerts')
      .values({ customer_id: customer.id, level: 'HIGH', score: 60, rule_codes: ['R01'] })
      .returning(['id', 'version'])
      .executeTakeFirstOrThrow();
    const results = await Promise.all(
      investigators.map(async (investigator) => {
        const { auth } = await signIn(app, investigator.email);
        return request(app)
          .post(`${alertsPath}/${alert.id}/assign`)
          .set(auth)
          .send({ assigneeId: investigator.id, version: alert.version });
      }),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = results.find(({ status }) => status === 200);
    expect(winner?.body.status).toBe('IN_REVIEW');
    expect(winner?.body.version).toBe(alert.version + 1);
  });

  it('returns a proposed high-severity disposition, then closes on approval of a fresh proposal', async () => {
    const { customer } = await fixture();
    const investigator = await createUser('INVESTIGATOR');
    const { auth: investigatorAuth } = await signIn(app, investigator.email);
    const { auth: supervisorAuth } = await signIn(app, (await createUser('SUPERVISOR')).email);
    const alert = await db
      .insertInto('alerts')
      .values({
        customer_id: customer.id,
        level: 'HIGH',
        score: 40,
        rule_codes: ['R01'],
        status: 'IN_REVIEW',
        assignee_id: investigator.id,
      })
      .returning(['id', 'version'])
      .executeTakeFirstOrThrow();
    const alertUrl = `${alertsPath}/${alert.id}`;
    const propose = (version: number) =>
      request(app)
        .post(`${alertUrl}/disposition`)
        .set(investigatorAuth)
        .send({ disposition: 'FALSE_POSITIVE', rationale, version })
        .expect(202);

    const first = await propose(alert.version);
    expect(first.body.status).toBe('PENDING_APPROVAL');
    const decision = await request(app)
      .post(`${approvalsPath}/${first.body.approvalId}/decision`)
      .set(supervisorAuth)
      .send({ decision: 'RETURN', reason: 'Please add a clearer explanation.', version: 1 })
      .expect(200);
    expect(decision.body.status).toBe('RETURNED');
    const revised = await request(app).get(alertUrl).set(investigatorAuth).expect(200);
    expect(revised.body.alert.status).toBe('IN_REVIEW');
    expect(revised.body.latestDisposition.decisionReason).toBe('Please add a clearer explanation.');
    const second = await propose(revised.body.alert.version);
    await request(app)
      .post(`${approvalsPath}/${second.body.approvalId}/decision`)
      .set(supervisorAuth)
      .send({ decision: 'APPROVE', version: 1 })
      .expect(200);
    const closed = await request(app).get(alertUrl).set(investigatorAuth).expect(200);
    expect(closed.body.alert).toMatchObject({
      status: 'CLOSED',
      disposition: 'FALSE_POSITIVE',
      rationale,
    });
  });
});

it('applies a restriction only after an independent supervisor approves and permits incoming credits', async () => {
  const { account } = await fixture();
  const { auth: requester } = await signIn(app, (await createUser('SUPERVISOR')).email);
  const { auth: approver } = await signIn(app, (await createUser('SUPERVISOR')).email);
  const { auth: teller } = await signIn(app, (await createUser('TELLER')).email);
  const cash = (kind: 'DEPOSIT' | 'WITHDRAWAL') =>
    request(app)
      .post('/api/v1/cash-transactions')
      .set(teller)
      .set('Idempotency-Key', randomUUID())
      .send({ accountId: account.id, kind, amountPaise: 100, reference: randomUUID() });
  const path = `/api/v1/accounts/${account.id}/restriction-requests`;
  const body = {
    target: 'DEBIT',
    reason: 'A second reviewer must consider the proposed debit restriction.',
  };
  await cash('DEPOSIT').expect(201);
  const result = await request(app).post(path).set(requester).send(body).expect(202);
  await request(app).post(path).set(requester).send(body).expect(409);
  const decisionPath = `${approvalsPath}/${result.body.id}/decision`;
  await request(app)
    .post(decisionPath)
    .set(requester)
    .send({ decision: 'APPROVE', version: 1 })
    .expect(403);
  await cash('WITHDRAWAL').expect(201);
  await request(app)
    .post(decisionPath)
    .set(approver)
    .send({ decision: 'APPROVE', version: 1 })
    .expect(200);
  const rejected = await cash('WITHDRAWAL').expect(422);
  expect(rejected.body.error.code).toBe('RESTRICTED');
  await cash('DEPOSIT').expect(201);
});
