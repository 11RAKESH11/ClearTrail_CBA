import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { auditActions, buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const path = '/api/v1/beneficiaries';

beforeEach(resetDb);
afterAll(() => db.destroy());

async function customerWithAccount() {
  const user = await createUser('CUSTOMER');
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: user.id,
      phone: '9876543210',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const account = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning('number')
    .executeTakeFirstOrThrow();
  return { number: account.number, ...(await signIn(app, user.email)) };
}

it('saves a payee once and only allows its owner to list and remove it', async () => {
  const owner = await customerWithAccount();
  const payee = await customerWithAccount();
  const body = { name: 'Example Payee', accountNumber: payee.number, bankCode: 'DEMO' };
  const responses = await Promise.all([
    request(app).post(path).set(owner.auth).send(body),
    request(app).post(path).set(owner.auth).send(body),
  ]);
  expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
  const added = responses.find((res) => res.status === 201)!.body;
  expect(added).toEqual({ ...body, id: expect.any(String) });

  await request(app)
    .get(path)
    .set(owner.auth)
    .expect(200, {
      beneficiaries: [{ ...added, accountNumber: `•••• ${payee.number.slice(-4)}` }],
    });
  await request(app).get(path).set(payee.auth).expect(200, { beneficiaries: [] });
  await request(app).delete(`${path}/${added.id}`).set(payee.auth).expect(404);
  await request(app).delete(`${path}/${added.id}`).set(owner.auth).expect(204);
  await request(app).get(path).set(owner.auth).expect(200, { beneficiaries: [] });
  expect((await auditActions()).filter((action) => action.startsWith('beneficiary.'))).toEqual([
    'beneficiary.added',
    'beneficiary.removed',
  ]);
});

it('validates internal and external payees and denies staff access', async () => {
  const owner = await customerWithAccount();
  const teller = await signIn(app, (await createUser('TELLER')).email);
  const body = { name: 'Example Payee', accountNumber: '01010101', bankCode: 'DEMO' };
  await request(app).get(path).set(teller.auth).expect(403);
  await request(app).post(path).set(owner.auth).send(body).expect(422);
  await request(app)
    .post(path)
    .set(owner.auth)
    .send({ ...body, accountNumber: owner.number })
    .expect(422);
  await request(app)
    .post(path)
    .set(owner.auth)
    .send({ ...body, bankCode: 'HARBOR', accountNumber: 1010101 })
    .expect(400);
  const external = await request(app)
    .post(path)
    .set(owner.auth)
    .send({ ...body, bankCode: 'HARBOR' })
    .expect(201);
  expect(external.body.accountNumber).toBe('01010101');
});
