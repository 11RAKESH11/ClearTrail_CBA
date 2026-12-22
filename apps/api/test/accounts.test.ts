import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const path = '/api/v1/accounts';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function customer() {
  const user = await createUser('CUSTOMER');
  const profile = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9876543210',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { ...profile, ...(await signIn(app, user.email)) };
}

it('serializes concurrent customer and teller opens at the five-account limit', async () => {
  const owner = await customer();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  await db
    .insertInto('accounts')
    .values(Array.from({ length: 4 }, () => ({ customer_id: owner.id, type: 'SAVINGS' as const })))
    .execute();

  const responses = await Promise.all([
    request(app).post(path).set(owner.auth).send({ type: 'CURRENT' }),
    request(app).post(path).set(teller.auth).send({ type: 'SAVINGS', customerId: owner.id }),
  ]);
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 422]);
  const list = await request(app).get(path).set(owner.auth).expect(200);
  expect(list.body.accounts).toHaveLength(5);
  expect(
    new Set(list.body.accounts.map((account: { number: string }) => account.number)).size,
  ).toBe(5);
});

it('scopes customer reads and denies account access to administrators', async () => {
  const owner = await customer();
  const other = await customer();
  const investigator = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const admin = await signIn(app, (await createUser('ADMIN')).email);
  const opened = await request(app)
    .post(path)
    .set(owner.auth)
    .send({ type: 'CURRENT' })
    .expect(201);
  const detail = `${path}/${opened.body.id}`;

  await request(app).get(detail).set(other.auth).expect(404);
  await request(app).get(path).set(other.auth).expect(200, { accounts: [] });
  await request(app).get(detail).set(investigator.auth).expect(200, opened.body);
  await request(app).get(detail).set(admin.auth).expect(403);
});
