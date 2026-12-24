import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { auditActions, buildApp, db, resetDb } from './helpers';
import {
  api,
  app,
  check,
  customer,
  openAccount,
  read,
  report,
  savePayee,
  staff,
  transfer,
  type Customer,
} from './reported-payments';

const DAY = 86_400_000;

beforeEach(resetDb);
afterAll(() => db.destroy());

const ask = (from: Customer, target: Record<string, string>, amountPaise: number, on = app) =>
  request(on)
    .post(`${api}/transfers/checks`)
    .set(from.auth)
    .send({ sourceAccountId: from.account.id, amountPaise, purposeCode: 'OTHER', ...target });

const warningFor = async (from: Customer, target: Record<string, string>, amountPaise: number) => {
  const { body } = await ask(from, target, amountPaise).expect(200);
  return body.warning;
};

const storedWarnings = () => db.selectFrom('payment_warnings').selectAll().execute();

/** Moves a payment into the past, as if it had been made that many days ago. */
const daysAgo = (transactionId: string, days: number) =>
  db
    .updateTable('transactions')
    .set({ posted_at: new Date(Date.now() - days * DAY) } as never)
    .where('id', '=', transactionId)
    .execute();

const pay = async (from: Customer, target: Record<string, string>, amountPaise: number) => {
  const { body } = await transfer(from, target, amountPaise).expect(201);
  return body.transactionId as string;
};

const lock = (person: Customer, restriction: 'DEBIT' | 'FULL') =>
  db.updateTable('accounts').set({ restriction }).where('id', '=', person.account.id).execute();

const setIncome = (person: Customer, rupees: number) =>
  db
    .updateTable('customers')
    .set({ declared_monthly_turnover_paise: rupees * 100 })
    .where('id', '=', person.id)
    .execute();

it('warns before a large first payment, and keeps the answer with the payment', async () => {
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  await setIncome(asha, 80_000);

  expect(await warningFor(asha, payee, 9_999_99)).toBeNull();
  const warning = await warningFor(asha, payee, 75_000_00);
  expect(warning).toEqual({
    id: expect.any(String),
    reason: 'NEW_PAYEE',
    recentPaise: 0,
    usualPaise: null,
    largestPaise: null,
  });

  // Looking at the same payment again is the same warning. Another amount is another payment.
  expect(await warningFor(asha, payee, 75_000_00)).toEqual(warning);
  expect((await warningFor(asha, payee, 74_000_00)).id).not.toBe(warning.id);
  expect(await storedWarnings()).toHaveLength(2);
  expect((await auditActions()).filter((action) => action === 'payment.warned')).toHaveLength(2);

  const paid = await transfer(asha, payee, 75_000_00)
    .send({ warning: { id: warning.id, answer: 'NEW_NUMBER' } })
    .expect(201);
  const stored = await storedWarnings();
  expect(stored.find(({ id }) => id === warning.id)).toMatchObject({
    transaction_id: paid.body.transactionId,
    answer: 'NEW_NUMBER',
  });
  expect(stored.find(({ id }) => id !== warning.id)).toMatchObject({
    transaction_id: null,
    answer: null,
  });
});

it('shows staff that the payer was warned, why, and what they answered', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const warning = await warningFor(asha, payee, 60_000_00);
  const paid = await transfer(asha, payee, 60_000_00)
    .send({ warning: { id: warning.id, answer: 'DANGER' } })
    .expect(201);
  const unwarned = await pay(asha, payee, 500_00);
  await check();
  await report(asha.auth, paid.body.transactionId, { reason: 'TRICKED' }).expect(201);
  await report(asha.auth, unwarned, { reason: 'TRICKED' }).expect(201);

  // The alert is about the person who received the money.
  const { items } = await read(investigator.auth, '/alerts');
  const detail = await read(investigator.auth, `/alerts/${items[0].id}`);
  expect(detail.alert.customerName).toBe('Farhan Ali');
  expect(detail.evaluations).toHaveLength(2);
  expect(detail.warnings).toEqual([
    {
      transactionId: paid.body.transactionId,
      reason: 'NEW_PAYEE',
      recentPaise: 0,
      usualPaise: null,
      largestPaise: null,
      answer: 'DANGER',
    },
  ]);
});

it('uses a lower limit for a small income, and adds up payments to a new payee', async () => {
  const asha = await customer('Asha Rao', 100_000_00);
  await setIncome(asha, 16_000);
  const bakery = await savePayee(asha, '400000000001', 'HARBOR');
  const other = await savePayee(asha, '400000000002', 'HARBOR');

  // A quarter of ₹16,000 is ₹4,000.
  expect(await warningFor(asha, bakery, 3_999_00)).toBeNull();
  expect(await warningFor(asha, bakery, 4_000_00)).toMatchObject({ reason: 'NEW_PAYEE' });

  await pay(asha, bakery, 2_500_00);
  expect(await warningFor(asha, bakery, 1_500_00)).toMatchObject({
    reason: 'NEW_PAYEE',
    recentPaise: 2_500_00,
    largestPaise: 2_500_00,
  });
  // Accounts at the other bank are told apart, although all of them are paid through one account.
  expect(await warningFor(asha, other, 1_500_00)).toBeNull();
});

it('questions a payee the customer knows only when they get far more than ever', async () => {
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  await setIncome(asha, 80_000);
  await daysAgo(await pay(asha, payee, 2_000_00), 30);
  await pay(asha, await savePayee(asha, '400000000009', 'HARBOR'), 9_000_00);

  expect(await warningFor(asha, payee, 19_999_00)).toBeNull();
  expect(await warningFor(asha, payee, 20_000_00)).toEqual({
    id: expect.any(String),
    reason: 'MUCH_MORE',
    recentPaise: 0,
    usualPaise: 2_000_00,
    largestPaise: 9_000_00,
  });
});

it('warns about a payee the customer reported, whatever the amount', async () => {
  const asha = await customer('Asha Rao', 50_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const priya = await customer('Priya Shah', 50_000_00);
  const priyasPayee = await savePayee(priya, farhan.account.number, 'DEMO');
  const paid = await pay(asha, payee, 3_000_00);
  await report(asha.auth, paid, { reason: 'TRICKED' }).expect(201);

  expect(await warningFor(asha, payee, 100_00)).toMatchObject({ reason: 'REPORTED_PAYEE' });
  // Nobody else learns that the account was reported.
  expect(await warningFor(priya, priyasPayee, 100_00)).toBeNull();
});

it('says nothing about own accounts or payments that cannot be made', async () => {
  const asha = await customer('Asha Rao', 50_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const own = await openAccount(asha.id);

  expect(await warningFor(asha, { targetAccountId: own.id }, 40_000_00)).toBeNull();
  expect(await warningFor(asha, payee, 50_000_01)).toBeNull();
  await lock(asha, 'DEBIT');
  expect(await warningFor(asha, payee, 40_000_00)).toBeNull();
  expect(await storedWarnings()).toHaveLength(0);
});

it('gives the same answer whatever the bank knows about the payee', async () => {
  const asha = await customer('Asha Rao', 90_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const before = await warningFor(asha, payee, 40_000_00);
  await lock(farhan, 'FULL');
  expect(await warningFor(asha, payee, 40_000_00)).toEqual(before);
});

it('accepts a warning only for the payment it was about, and only once', async () => {
  const asha = await customer('Asha Rao', 200_000_00);
  const priya = await customer('Priya Shah', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const other = await savePayee(asha, priya.account.number, 'DEMO');
  const priyasPayee = await savePayee(priya, farhan.account.number, 'DEMO');
  const { id } = await warningFor(asha, payee, 40_000_00);
  const warning = { id, answer: 'NONE' };
  const balance = async (person: Customer) =>
    (
      await db
        .selectFrom('accounts')
        .select('balance_paise')
        .where('id', '=', person.account.id)
        .executeTakeFirstOrThrow()
    ).balance_paise;

  const refused = [
    transfer(asha, payee, 41_000_00).send({ warning }),
    transfer(asha, other, 40_000_00).send({ warning }),
    transfer(priya, priyasPayee, 40_000_00).send({ warning }),
    transfer(asha, payee, 40_000_00).send({ warning: { ...warning, id: randomUUID() } }),
  ];
  for (const attempt of refused) {
    const { body } = await attempt.expect(409);
    expect(body.error.code).toBe('WARNING_MISMATCH');
  }
  // Nothing moved, because the payment and the warning are kept together or not at all.
  expect(await balance(asha)).toBe(200_000_00);
  expect(await balance(farhan)).toBe(0);

  await transfer(asha, payee, 40_000_00).send({ warning }).expect(201);
  await transfer(asha, payee, 40_000_00).send({ warning }).expect(409);
  expect(await balance(farhan)).toBe(40_000_00);
  await transfer(asha, payee, 100_00)
    .send({ warning: { ...warning, answer: 'MAYBE' } })
    .expect(400);
});

it('repeats the receipt when the same payment is sent again after a warning', async () => {
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const { id } = await warningFor(asha, payee, 40_000_00);
  const key = randomUUID();
  const send = () =>
    transfer(asha, payee, 40_000_00)
      .set('Idempotency-Key', key)
      .send({ warning: { id, answer: 'SELLER' } })
      .expect(201);
  const first = await send();
  expect((await send()).body).toEqual(first.body);
});

it('is only for customers, about their own accounts, and not without end', async () => {
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali', 200_000_00);
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const teller = await staff('TELLER');
  await ask({ ...asha, auth: teller.auth }, payee, 40_000_00).expect(403);
  await ask({ ...asha, auth: farhan.auth }, payee, 40_000_00).expect(404);
  await ask(asha, { beneficiaryId: randomUUID() }, 40_000_00).expect(404);
  await ask(asha, {}, 40_000_00).expect(400);

  const limited = buildApp();
  for (let i = 0; i < 60; i += 1) await ask(asha, payee, 100_00, limited).expect(200);
  await ask(asha, payee, 100_00, limited).expect(429);
});

it('counts payments that were stopped after a warning', async () => {
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 200_000_00);
  const farhan = await customer('Farhan Ali');
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  await warningFor(asha, payee, 90_000_00);
  await warningFor(asha, payee, 80_000_00);
  const { id } = await warningFor(asha, payee, 30_000_00);
  await transfer(asha, payee, 30_000_00)
    .send({ warning: { id, answer: 'NONE' } })
    .expect(201);

  const { rows } = await sql<{ today: string }>`
    select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as today
  `.execute(db);
  const { today } = rows[0]!;
  expect(
    await read(supervisor.auth, `/analytics/overview?from=${today}&to=${today}`),
  ).toMatchObject({ warnedPayments: 3, stoppedPayments: 2 });
});
