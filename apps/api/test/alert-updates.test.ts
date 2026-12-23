import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';

const app = buildApp();
const updates = '/api/v1/alerts/updates';
type Auth = Awaited<ReturnType<typeof signIn>>['auth'];

beforeEach(resetDb);
afterAll(() => db.destroy());

const staff = async (role: 'TELLER' | 'INVESTIGATOR' | 'SUPERVISOR' | 'ADMIN') => {
  const user = await createUser(role);
  return { ...user, ...(await signIn(app, user.email)) };
};

async function customer(fullName: string) {
  const user = await createUser('CUSTOMER');
  await db.updateTable('users').set({ full_name: fullName }).where('id', '=', user.id).execute();
  const { id } = await db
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
    .values({ customer_id: id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { email: user.email, accountId: account.id };
}

/** Posts ₹10,50,000 in cash, which rule R01 flags, and lets the worker evaluate it. */
async function largeDeposit(teller: Auth, accountId: string) {
  await request(app)
    .post('/api/v1/cash-transactions')
    .set(teller)
    .set('Idempotency-Key', randomUUID())
    .send({ accountId, kind: 'DEPOSIT', amountPaise: 1_050_000_00, reference: randomUUID() })
    .expect(201);
  while (await processEvaluationTask(db));
}

async function read(auth: Auth) {
  const { body } = await request(app).get(updates).set(auth).expect(200);
  return body as {
    unseen: number;
    items: {
      id: string;
      customerName: string;
      level: string;
      ruleCodes: string[];
      lastActivityAt: string;
      version: number;
      position: number;
      unseen: boolean;
      isNew: boolean;
    }[];
  };
}

/** Each alert as "name: state", newest first. */
const states = async (auth: Auth) =>
  (await read(auth)).items.map(
    (item) =>
      `${item.customerName}: ${item.unseen ? (item.isNew ? 'new alert' : 'new activity') : 'seen'}`,
  );

const markSeen = (auth: Auth, position: number) =>
  request(app).post(`${updates}/seen`).set(auth).send({ position }).expect(204);

it('shows a payment that raised an alert to each member of staff until they have seen it', async () => {
  const teller = await staff('TELLER');
  const reader = await staff('INVESTIGATOR');
  const colleague = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao');
  expect(await read(reader.auth)).toEqual({ unseen: 0, items: [] });

  await largeDeposit(teller.auth, asha.accountId);
  const { unseen, items } = await read(reader.auth);
  expect(unseen).toBe(1);
  expect(items).toEqual([
    {
      id: expect.any(String),
      customerName: 'Asha Rao',
      level: 'HIGH',
      ruleCodes: expect.arrayContaining(['R01']),
      lastActivityAt: expect.any(String),
      version: 1,
      position: expect.any(Number),
      unseen: true,
      isNew: true,
      reported: false,
    },
  ]);

  // Opening the alert is enough, and only counts for the person who opened it.
  await request(app).get(`/api/v1/alerts/${items[0]!.id}`).set(reader.auth).expect(200);
  expect(await states(reader.auth)).toEqual(['Asha Rao: seen']);
  expect(await states(colleague.auth)).toEqual(['Asha Rao: new alert']);

  // A second payment joins the open alert, which makes it worth another look.
  await largeDeposit(teller.auth, asha.accountId);
  const again = await read(reader.auth);
  expect(again.unseen).toBe(1);
  expect(again.items).toHaveLength(1);
  expect(again.items[0]).toMatchObject({ id: items[0]!.id, version: 2, isNew: false });
  expect(again.items[0]!.position).toBeGreaterThan(items[0]!.position);
  expect(await states(colleague.auth)).toEqual(['Asha Rao: new alert']);
});

it('remembers how far each person has read, and never goes back or ahead', async () => {
  const teller = await staff('TELLER');
  const reader = await staff('INVESTIGATOR');
  const colleague = await staff('INVESTIGATOR');
  await largeDeposit(teller.auth, (await customer('Asha Rao')).accountId);
  await largeDeposit(teller.auth, (await customer('Ravi Kumar')).accountId);
  const [newest, older] = (await read(reader.auth)).items;
  expect([newest!.customerName, older!.customerName]).toEqual(['Ravi Kumar', 'Asha Rao']);

  await markSeen(reader.auth, older!.position);
  expect(await states(reader.auth)).toEqual(['Ravi Kumar: new alert', 'Asha Rao: seen']);
  await markSeen(reader.auth, newest!.position);
  await markSeen(reader.auth, older!.position);
  expect(await states(reader.auth)).toEqual(['Ravi Kumar: seen', 'Asha Rao: seen']);
  expect((await read(colleague.auth)).unseen).toBe(2);

  // A position that does not exist yet must not hide the next alert.
  await markSeen(reader.auth, Number.MAX_SAFE_INTEGER);
  await largeDeposit(teller.auth, (await customer('Neha Tiwari')).accountId);
  expect((await states(reader.auth))[0]).toBe('Neha Tiwari: new alert');
  await request(app).post(`${updates}/seen`).set(reader.auth).send({ position: -1 }).expect(400);
});

it('tells investigators about unclaimed and own open alerts, and supervisors about all', async () => {
  const teller = await staff('TELLER');
  const reader = await staff('INVESTIGATOR');
  const colleague = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  for (const name of ['Asha Rao', 'Ravi Kumar', 'Neha Tiwari', 'Farhan Ali']) {
    await largeDeposit(teller.auth, (await customer(name)).accountId);
  }
  const [farhan, neha, ravi] = (await read(supervisor.auth)).items;
  const change = (id: string, values: { assignee_id?: string; status: 'IN_REVIEW' | 'CLOSED' }) =>
    db.updateTable('alerts').set(values).where('id', '=', id).execute();
  await change(farhan!.id, { status: 'CLOSED' });
  await change(neha!.id, { assignee_id: colleague.id, status: 'IN_REVIEW' });
  await change(ravi!.id, { assignee_id: reader.id, status: 'IN_REVIEW' });

  const names = async (auth: Auth) => (await read(auth)).items.map((item) => item.customerName);
  expect(await names(reader.auth)).toEqual(['Ravi Kumar', 'Asha Rao']);
  expect(await names(colleague.auth)).toEqual(['Neha Tiwari', 'Asha Rao']);
  expect(await names(supervisor.auth)).toEqual(['Neha Tiwari', 'Ravi Kumar', 'Asha Rao']);
  expect((await read(supervisor.auth)).unseen).toBe(3);
});

it('lists 20 alerts at most, and never drops an unseen one for a seen one', async () => {
  const reader = await staff('INVESTIGATOR');
  const { accountId } = await customer('Asha Rao');
  const { customer_id } = await db
    .selectFrom('accounts')
    .select('customer_id')
    .where('id', '=', accountId)
    .executeTakeFirstOrThrow();
  const alerts = await db
    .insertInto('alerts')
    .values(
      Array.from({ length: 23 }, () => ({
        customer_id: customer_id!,
        level: 'HIGH' as const,
        score: 50,
        rule_codes: ['R01'],
      })),
    )
    .returning('id')
    .execute();
  const newestFirst = alerts.map(({ id }) => id).reverse();
  const log = async (action: string, actorId: string | null, ids: string[]) => {
    for (const id of ids) {
      await db
        .insertInto('audit_log')
        .values({
          actor_id: actorId,
          action,
          resource_type: 'alert',
          resource_id: id,
          metadata: '{}',
        })
        .execute();
    }
  };
  await log('alert.created', null, newestFirst.toReversed());
  const before = await read(reader.auth);
  expect(before.unseen).toBe(23);
  expect(before.items.map(({ id }) => id)).toEqual(newestFirst.slice(0, 20));

  await log('alert.viewed', reader.id, newestFirst.slice(0, 21));
  const after = await read(reader.auth);
  expect(after.unseen).toBe(2);
  expect(after.items.map(({ id }) => id)).toEqual([
    ...newestFirst.slice(0, 18),
    ...newestFirst.slice(21),
  ]);
});

it('keeps customers, tellers and administrators out', async () => {
  const { email } = await customer('Asha Rao');
  const others = [await signIn(app, email), await staff('TELLER'), await staff('ADMIN')];
  for (const { auth } of others) {
    await request(app).get(updates).set(auth).expect(403);
    await request(app).post(`${updates}/seen`).set(auth).send({ position: 0 }).expect(403);
  }
  await request(app).get(updates).expect(401);
});
