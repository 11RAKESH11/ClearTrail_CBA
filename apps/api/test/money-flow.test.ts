import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { db, resetDb } from './helpers';
import {
  api,
  app,
  customer,
  openAccount,
  read,
  savePayee,
  staff,
  transfer,
} from './reported-payments';

beforeEach(resetDb);
afterAll(() => db.destroy());

const DAY_MS = 86_400_000;
const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

const postedAt = (id: string, date: Date) =>
  db.updateTable('transactions').set({ posted_at: date }).where('id', '=', id).execute();

it('adds up money in and out by day, by month and by purpose', async () => {
  const today = indianDay.format(new Date());
  const midnight = Date.parse(`${today}T00:00:00+05:30`);
  const asha = await customer('Asha Rao', 500_000);
  const savings = await openAccount(asha.id);
  const ravi = await customer('Ravi Kumar', 100_000);
  const payee = await savePayee(asha, ravi.account.number, 'DEMO');
  const spend = async (amountPaise: number, purposeCode: string, date: Date) => {
    const { body } = await transfer(asha, { ...payee, purposeCode }, amountPaise).expect(201);
    await postedAt(body.transactionId, date);
  };

  await spend(20_000, 'FAMILY', new Date(midnight));
  await spend(15_000, 'FAMILY', new Date(midnight - 29 * DAY_MS));
  await spend(10_000, 'BILLS', new Date(midnight - 30 * DAY_MS));
  await spend(7_000, 'OTHER', new Date(midnight - 400 * DAY_MS));
  // Between her own accounts, so it is neither income nor spending.
  await transfer(asha, { targetAccountId: savings.id }, 40_000).expect(201);
  const teller = await staff('TELLER');
  await request(app)
    .post(`${api}/cash-transactions`)
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: savings.id,
      kind: 'WITHDRAWAL',
      amountPaise: 5_000,
      reference: 'counter-1',
    })
    .expect(201);
  const received = await transfer(
    ravi,
    await savePayee(ravi, asha.account.number, 'DEMO'),
    30_000,
  ).expect(201);
  await postedAt(received.body.transactionId, new Date(midnight - 1));

  const { months, days, spending } = await read(asha.auth, '/accounts/money-flow');
  expect(spending).toEqual([
    { purpose: 'FAMILY', amountPaise: 35_000 },
    { purpose: 'CASH', amountPaise: 5_000 },
  ]);
  expect(days).toHaveLength(60);
  expect(days.at(-1)).toEqual({ day: today, inPaise: 0, outPaise: 25_000 });
  expect(days.at(-2)).toMatchObject({ inPaise: 30_000, outPaise: 0 });
  expect(days.at(-30)).toMatchObject({ inPaise: 0, outPaise: 15_000 });
  expect(days.at(-31)).toMatchObject({ inPaise: 0, outPaise: 10_000 });

  expect(months).toHaveLength(6);
  expect(months.at(-1).month).toBe(today.slice(0, 7));
  const sum = (key: string) =>
    months.reduce((total: number, month: Record<string, number>) => total + (month[key] ?? 0), 0);
  expect([sum('inPaise'), sum('outPaise')]).toEqual([30_000, 50_000]);

  const his = await read(ravi.auth, '/accounts/money-flow');
  expect(his.spending).toEqual([{ purpose: 'OTHER', amountPaise: 30_000 }]);
  expect(his.days.at(-1)).toEqual({ day: today, inPaise: 20_000, outPaise: 0 });
  expect(his.days.at(-2)).toMatchObject({ inPaise: 0, outPaise: 30_000 });
});

it('answers customers only', async () => {
  await request(app).get(`${api}/accounts/money-flow`).expect(401);
  const investigator = await staff('INVESTIGATOR');
  await request(app).get(`${api}/accounts/money-flow`).set(investigator.auth).expect(403);
});
