import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const payees = '/api/v1/beneficiaries';
const checks = `${payees}/name-checks`;

beforeEach(resetDb);
afterAll(() => db.destroy());

async function customer(fullName: string) {
  const user = await createUser('CUSTOMER');
  await db.updateTable('users').set({ full_name: fullName }).where('id', '=', user.id).execute();
  const { id } = await db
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
    .values({ customer_id: id, type: 'SAVINGS', balance_paise: 100_000 })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
  return { userId: user.id, account, ...(await signIn(app, user.email)) };
}

it('says how a typed name compares and records it, without giving the real name away', async () => {
  const payer = await customer('Asha Rao');
  const { account } = await customer('Priya Deshmukh');
  const check = (name: string) =>
    request(app)
      .post(checks)
      .set(payer.auth)
      .send({ name, accountNumber: account.number, bankCode: 'DEMO' });

  await check('PRIYA  Deshmukh').expect(200, { result: 'MATCH' });
  await check('Priya Deshmuk').expect(200, { result: 'CLOSE' });
  await check('Rohan Malhotra').expect(200, { result: 'NO_MATCH' });

  const log = await db
    .selectFrom('audit_log')
    .select(['actor_id', 'resource_type', 'resource_id', 'metadata'])
    .where('action', '=', 'beneficiary.name_checked')
    .orderBy('seq')
    .execute();
  expect(log).toEqual(
    ['MATCH', 'CLOSE', 'NO_MATCH'].map((result) => ({
      actor_id: payer.userId,
      resource_type: 'account',
      resource_id: account.id,
      metadata: { result },
    })),
  );
});

it('leaves other banks and accounts that cannot be saved unchecked', async () => {
  const payer = await customer('Asha Rao');
  const closed = await customer('Neha Tiwari');
  await db
    .updateTable('accounts')
    .set({ closed_at: new Date(), balance_paise: 0 })
    .where('id', '=', closed.account.id)
    .execute();
  for (const [accountNumber, bankCode] of [
    [closed.account.number, 'HARBOR'],
    [closed.account.number, 'DEMO'],
    [payer.account.number, 'DEMO'],
    ['01010101', 'DEMO'],
  ]) {
    await request(app)
      .post(checks)
      .set(payer.auth)
      .send({ name: 'Neha Tiwari', accountNumber, bankCode })
      .expect(200, { result: 'NOT_CHECKED' });
  }
  const invalid = await request(app)
    .post(checks)
    .set(payer.auth)
    .send({ name: 'N', accountNumber: '123', bankCode: 'DEMO' })
    .expect(400);
  expect(invalid.body.error.details.map(({ field }: { field: string }) => field)).toEqual([
    'name',
    'accountNumber',
  ]);
});

it('compares saved payees for their owner, and never stops saving or paying one', async () => {
  const payer = await customer('Asha Rao');
  const payee = await customer('Priya Deshmukh');
  const save = async (name: string, accountNumber: string, bankCode: string) => {
    const saved = await request(app)
      .post(payees)
      .set(payer.auth)
      .send({ name, accountNumber, bankCode })
      .expect(201);
    return saved.body.id as string;
  };
  const wrongName = await save('Rohan Malhotra', payee.account.number, 'DEMO');
  const elsewhere = await save('Rohan Malhotra', payee.account.number, 'HARBOR');
  const results = async (auth: typeof payer.auth) => {
    const { body } = await request(app).get(checks).set(auth).expect(200);
    return Object.fromEntries(
      (body.nameChecks as { beneficiaryId: string; result: string }[]).map((check) => [
        check.beneficiaryId,
        check.result,
      ]),
    );
  };
  expect(await results(payer.auth)).toEqual({
    [wrongName]: 'NO_MATCH',
    [elsewhere]: 'NOT_CHECKED',
  });
  expect(await results(payee.auth)).toEqual({});

  await request(app)
    .post('/api/v1/transfers')
    .set(payer.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      sourceAccountId: payer.account.id,
      beneficiaryId: wrongName,
      amountPaise: 1000,
      purposeCode: 'FAMILY',
    })
    .expect(201);
});

it('limits how many names one customer can try, by checking or by saving', async () => {
  const payer = await customer('Asha Rao');
  const { auth } = await customer('Ravi Kumar');
  const body = { name: 'Priya', accountNumber: '01010101', bankCode: 'DEMO' };
  for (let times = 0; times < 20; times++) {
    await request(app).post(checks).set(payer.auth).send(body).expect(200);
    await request(app).post(payees).set(payer.auth).send(body).expect(422);
  }
  for (const path of [checks, payees]) {
    const refused = await request(app).post(path).set(payer.auth).send(body).expect(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(3500);
  }
  await request(app).get(checks).set(payer.auth).expect(200);
  await request(app).post(checks).set(auth).send(body).expect(200);
});

it('is only for signed-in customers', async () => {
  await request(app).get(checks).expect(401);
  for (const role of ['TELLER', 'INVESTIGATOR', 'SUPERVISOR', 'ADMIN'] as const) {
    const { auth } = await signIn(app, (await createUser(role)).email);
    await request(app).get(checks).set(auth).expect(403);
    await request(app).post(checks).set(auth).send({}).expect(403);
  }
});
