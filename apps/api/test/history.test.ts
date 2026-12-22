import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const api = '/api/v1';
const registrationPassword = 'a distinct customer passphrase';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function customer() {
  const email = `customer-${randomUUID()}@demobank.test`;
  await request(app)
    .post(`${api}/auth/register`)
    .send({
      email,
      fullName: 'History Test Customer',
      password: registrationPassword,
      phone: '9000000001',
      occupationCode: 'SALARIED',
      declaredMonthlyTurnoverPaise: 0,
    })
    .expect(202);
  const { auth } = await signIn(app, email, registrationPassword);
  const profile = await db
    .selectFrom('customers')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select('customers.id')
    .where('users.email', '=', email)
    .executeTakeFirstOrThrow();
  const account = await db
    .selectFrom('accounts')
    .where('customer_id', '=', profile.id)
    .select('id')
    .executeTakeFirstOrThrow();
  return { id: profile.id, accountId: account.id, auth };
}

function cash(
  auth: Record<string, string>,
  accountId: string,
  kind: 'DEPOSIT' | 'WITHDRAWAL',
  amountPaise: number,
  reference: string = randomUUID(),
) {
  return request(app)
    .post(`${api}/cash-transactions`)
    .set(auth)
    .set('Idempotency-Key', randomUUID())
    .send({ accountId, kind, amountPaise, reference })
    .expect(201);
}

function setPostedAt(id: string, timestamp: string) {
  return db
    .updateTable('transactions')
    .set({ posted_at: new Date(timestamp) })
    .where('id', '=', id)
    .execute();
}

it('filters by inclusive IST dates and enforces role and transaction scope', async () => {
  const owner = await customer();
  const other = await customer();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const otherTeller = await signIn(app, (await createUser('TELLER')).email);
  const investigator = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const prior = await cash(teller.auth, owner.accountId, 'DEPOSIT', 1500);
  const first = await cash(teller.auth, owner.accountId, 'DEPOSIT', 2000);
  const next = await cash(teller.auth, owner.accountId, 'DEPOSIT', 3000);
  await setPostedAt(prior.body.transactionId, '2026-12-02T18:29:59.999Z');
  await setPostedAt(first.body.transactionId, '2026-12-02T18:30:00.000Z');
  await setPostedAt(next.body.transactionId, '2026-12-03T18:30:00.000Z');

  const filter = { from: '2026-12-03', to: '2026-12-03' };
  const accountHistory = `${api}/accounts/${owner.accountId}/transactions`;
  const day = await request(app).get(accountHistory).query(filter).set(owner.auth).expect(200);
  expect(day.body.total).toBe(1);
  expect(day.body.items).toEqual([
    expect.objectContaining({
      id: first.body.transactionId,
      amountPaise: 2000,
      postedAt: '2026-12-02T18:30:00.000Z',
      balanceAfterPaise: 3500,
      direction: 'CREDIT',
      source: { label: 'Cash counter', accountId: null, accountNumber: null, bankCode: null },
    }),
  ]);
  await request(app).get(accountHistory).query(filter).set(other.auth).expect(404);
  await request(app)
    .get(accountHistory)
    .query({ ...filter, pageSize: 101 })
    .set(owner.auth)
    .expect(400);
  await request(app).get(`${api}/transactions`).query(filter).set(owner.auth).expect(403);
  const filtered = await request(app)
    .get(`${api}/transactions`)
    .query({ customerId: owner.id, type: 'DEPOSIT', minAmount: 2000, maxAmount: 2000 })
    .set(investigator.auth)
    .expect(200);
  expect(filtered.body.total).toBe(1);
  expect(filtered.body.items).toEqual([expect.objectContaining({ id: first.body.transactionId })]);

  const detail = `${api}/transactions/${first.body.transactionId}`;
  await request(app).get(detail).set(other.auth).expect(404);
  await request(app).get(detail).set(teller.auth).expect(200);
  await request(app).get(detail).set(otherTeller.auth).expect(404);
});

it('exports reconciled balances and renders beneficiary and reference formulas as text', async () => {
  const owner = await customer();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const opening = await cash(teller.auth, owner.accountId, 'DEPOSIT', 500_000);
  const withdrawal = await cash(teller.auth, owner.accountId, 'WITHDRAWAL', 12_345, '=SUM(1,1)');
  const payee = await request(app)
    .post(`${api}/beneficiaries`)
    .set(owner.auth)
    .send({ name: '=SUM(2,2)', accountNumber: '30001234', bankCode: 'HARBOR' })
    .expect(201);
  const payment = await request(app)
    .post(`${api}/transfers`)
    .set(owner.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      sourceAccountId: owner.accountId,
      beneficiaryId: payee.body.id,
      amountPaise: 20_000,
      purposeCode: 'BILLS',
    })
    .expect(201);
  await request(app).delete(`${api}/beneficiaries/${payee.body.id}`).set(owner.auth).expect(204);
  await setPostedAt(opening.body.transactionId, '2026-12-02T17:00:00.000Z');
  await setPostedAt(withdrawal.body.transactionId, '2026-12-02T18:30:00.000Z');
  await setPostedAt(payment.body.transactionId, '2026-12-03T12:00:00.000Z');

  const statement = `${api}/accounts/${owner.accountId}/statement`;
  const withEntries = await request(app)
    .get(statement)
    .set(owner.auth)
    .query({ from: '2026-12-03', to: '2026-12-03' })
    .expect(200)
    .expect('Content-Type', /text\/csv/);
  expect(withEntries.headers['content-disposition']).toContain(
    'statement-2026-12-03-to-2026-12-03.csv',
  );
  expect(withEntries.text).toContain(',Opening balance,,,,,,5000.00');
  expect(withEntries.text).toContain('"\'=SUM(1,1)",123.45,,4876.55');
  expect(withEntries.text).toContain('"\'=SUM(2,2) •••• 1234","",200.00,,4676.55');
  expect(withEntries.text).toContain(',Closing balance,,,,,,4676.55');
  expect(withEntries.text).not.toContain('30001234');

  const withoutEntries = await request(app)
    .get(statement)
    .set(owner.auth)
    .query({ from: '2026-12-04', to: '2026-12-04' })
    .expect(200);
  expect(withoutEntries.text).toContain(',Opening balance,,,,,,4676.55');
  expect(withoutEntries.text).toContain(',Closing balance,,,,,,4676.55');
  await request(app)
    .get(statement)
    .set(owner.auth)
    .query({ from: '2025-01-01', to: '2026-01-02' })
    .expect(400);
  await request(app)
    .get(statement)
    .set(teller.auth)
    .query({ from: '2026-12-03', to: '2026-12-03' })
    .expect(403);
});
