import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();

beforeEach(resetDb);
afterAll(() => db.destroy());

async function makeAccount(phone: string) {
  const user = await createUser('CUSTOMER');
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone,
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 100_000_000,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
  return { account, customer, user, ...(await signIn(app, user.email)) };
}

it('shows posted ring amounts and masked attribute links and highlights the persisted R09 path', async () => {
  const [a, b, c, investigator, teller] = await Promise.all([
    makeAccount('9000000001'),
    makeAccount('9000000001'),
    makeAccount('9000000002'),
    createUser('INVESTIGATOR'),
    createUser('TELLER'),
  ]);
  const [reviewer, counter] = await Promise.all([
    signIn(app, investigator.email),
    signIn(app, teller.email),
  ]);
  await request(app)
    .post('/api/v1/cash-transactions')
    .set(counter.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      kind: 'DEPOSIT',
      accountId: a.account.id,
      amountPaise: 50_000_000,
      reference: randomUUID(),
    })
    .expect(201);

  async function transfer(from: typeof a, to: typeof a, amountPaise: number) {
    const beneficiary = await request(app)
      .post('/api/v1/beneficiaries')
      .set(from.auth)
      .send({ name: 'Demo Payee', accountNumber: to.account.number, bankCode: 'DEMO' })
      .expect(201);
    return request(app)
      .post('/api/v1/transfers')
      .set(from.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        sourceAccountId: from.account.id,
        beneficiaryId: beneficiary.body.id,
        amountPaise,
        purposeCode: 'OTHER',
      })
      .expect(201);
  }
  const first = await transfer(a, b, 50_000_000);
  const middle = await transfer(b, c, 45_000_000);
  const closing = await transfer(c, a, 42_000_000);
  for (let i = 0; i < 7; i += 1) expect((await processEvaluationTask(db))?.status).toBe('DONE');
  const result = await db
    .selectFrom('evaluation_results')
    .selectAll()
    .where('code', '=', 'R09')
    .where('matched', '=', true)
    .executeTakeFirstOrThrow();
  expect(result.contributing_txn_ids).toEqual([
    first.body.transactionId,
    middle.body.transactionId,
    closing.body.transactionId,
  ]);

  const path = `/api/v1/network/accounts/${a.account.id}`;
  await request(app).get(path).set(a.auth).expect(403);
  await request(app).get(`${path}?depth=4`).set(reviewer.auth).expect(400);
  const [graph] = await Promise.all(
    Array.from({ length: 6 }, () => request(app).get(path).set(reviewer.auth).expect(200)),
  );
  const views = await db
    .selectFrom('audit_log')
    .select('seq')
    .where('resource_id', '=', a.account.id)
    .where('action', '=', 'network.viewed')
    .execute();
  expect(views).toHaveLength(6);
  if (!graph) throw new Error('Expected a graph response');
  expect(graph.body).toMatchObject({ truncated: false, rootAccountId: a.account.id });
  expect(graph.body.nodes).toHaveLength(3);
  expect(graph.body.nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: a.account.id,
        number: `•••• ${a.account.number.slice(-4)}`,
      }),
    ]),
  );
  expect(graph.body.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sourceAccountId: a.account.id,
        targetAccountId: b.account.id,
        amountPaise: 50_000_000,
        count: 1,
        onCycle: true,
      }),
      expect.objectContaining({
        sourceAccountId: b.account.id,
        targetAccountId: c.account.id,
        amountPaise: 45_000_000,
        count: 1,
        onCycle: true,
      }),
      expect.objectContaining({
        sourceAccountId: c.account.id,
        targetAccountId: a.account.id,
        amountPaise: 42_000_000,
        count: 1,
        onCycle: true,
      }),
    ]),
  );
  expect(graph.body.attributeLinks).toContainEqual({
    sourceAccountId: a.account.id,
    targetAccountId: b.account.id,
    kind: 'SHARED_PHONE',
  });
  expect(JSON.stringify(graph.body)).not.toContain('9000000001');
}, 15_000);

it('returns a bounded graph with truncation when more than 150 nodes qualify', async () => {
  const owner = await makeAccount('9000000001');
  const siblings = await db
    .insertInto('accounts')
    .values(
      Array.from({ length: 150 }, () => ({
        customer_id: owner.customer.id,
        type: 'SAVINGS' as const,
      })),
    )
    .returning('id')
    .execute();
  await db
    .insertInto('transactions')
    .values(
      siblings.map((sibling) => ({
        type: 'TRANSFER',
        channel: 'ONLINE',
        source_account_id: owner.account.id,
        target_account_id: sibling.id,
        amount_paise: 100,
        initiated_by: owner.user.id,
      })),
    )
    .execute();

  const supervisor = await signIn(app, (await createUser('SUPERVISOR')).email);
  const graph = await request(app)
    .get(`/api/v1/network/accounts/${owner.account.id}?depth=1`)
    .set(supervisor.auth)
    .expect(200);
  expect(graph.body.truncated).toBe(true);
  expect(graph.body.nodes).toHaveLength(150);
  expect(graph.body.edges).toHaveLength(149);
});

it('includes all of the last IST day at PostgreSQL timestamp precision', async () => {
  const sender = await makeAccount('9000000001');
  const receiver = await makeAccount('9000000002');
  const base = {
    type: 'TRANSFER' as const,
    channel: 'ONLINE' as const,
    source_account_id: sender.account.id,
    target_account_id: receiver.account.id,
    amount_paise: 100,
    initiated_by: sender.user.id,
  };
  await db
    .insertInto('transactions')
    .values([
      { ...base, posted_at: sql<Date>`timestamptz '2026-12-03 18:29:59.999500+00'` },
      { ...base, posted_at: sql<Date>`timestamptz '2026-12-03 18:30:00+00'` },
    ])
    .execute();
  const actor = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const graph = await request(app)
    .get(`/api/v1/network/accounts/${sender.account.id}`)
    .query({ from: '2026-12-03', to: '2026-12-03', depth: 1 })
    .set(actor.auth)
    .expect(200);
  expect(graph.body.edges).toEqual([expect.objectContaining({ count: 1, amountPaise: 100 })]);
});
