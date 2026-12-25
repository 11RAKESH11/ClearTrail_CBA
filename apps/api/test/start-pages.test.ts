import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser, db, resetDb } from './helpers';
import { api, app, customer, read, staff, type Auth, type Customer } from './reported-payments';

beforeEach(resetDb);
afterAll(() => db.destroy());

const refuses = async (path: string, ...others: Auth[]) => {
  await request(app).get(`${api}${path}`).expect(401);
  for (const auth of others) await request(app).get(`${api}${path}`).set(auth).expect(403);
};

describe('the counter of a teller', () => {
  const path = '/cash-transactions';
  const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

  async function post(auth: Auth, to: Customer, kind: string, amountPaise: number, at?: number) {
    const { body } = await request(app)
      .post(`${api}${path}`)
      .set(auth)
      .set('Idempotency-Key', randomUUID())
      .send({ accountId: to.account.id, kind, amountPaise, reference: randomUUID() })
      .expect(201);
    const id = body.transactionId as string;
    if (at) {
      await db
        .updateTable('transactions')
        .set({ posted_at: new Date(at) })
        .where('id', '=', id)
        .execute();
    }
    return id;
  }

  it('adds up the own cash of today and lists the own latest entries', async () => {
    const midnight = Date.parse(`${indianDay.format(new Date())}T00:00:00+05:30`);
    const ravi = await staff('TELLER');
    const colleague = await staff('TELLER');
    const asha = await customer('Asha Rao', 500_000);
    const nobody = { inPaise: 0, outPaise: 0, entries: 0 };
    expect(await read(ravi.auth, path)).toEqual({ today: nobody, latest: [] });

    await post(colleague.auth, asha, 'DEPOSIT', 900_000);
    const late = await post(ravi.auth, asha, 'WITHDRAWAL', 7_000, midnight - 1);
    const first = await post(ravi.auth, asha, 'DEPOSIT', 20_000, midnight);
    const second = await post(ravi.auth, asha, 'WITHDRAWAL', 5_000, midnight + 1);

    const accountNumber = `•••• ${asha.account.number.slice(-4)}`;
    const entry = (id: string, type: string, amountPaise: number, at: number) => ({
      id,
      type,
      amountPaise,
      postedAt: new Date(at).toISOString(),
      customerName: 'Asha Rao',
      accountNumber,
    });
    expect(await read(ravi.auth, path)).toEqual({
      today: { inPaise: 20_000, outPaise: 5_000, entries: 2 },
      latest: [
        entry(second, 'WITHDRAWAL', 5_000, midnight + 1),
        entry(first, 'DEPOSIT', 20_000, midnight),
        entry(late, 'WITHDRAWAL', 7_000, midnight - 1),
      ],
    });

    for (let more = 0; more < 4; more++) await post(ravi.auth, asha, 'DEPOSIT', 1_000);
    const { today, latest } = await read(ravi.auth, path);
    expect(today.entries).toBe(6);
    expect(latest).toHaveLength(6);
    expect(latest.at(-1).id).toBe(first);
  });

  it('answers tellers only', async () => {
    const others = [await customer('Asha Rao'), await staff('INVESTIGATOR'), await staff('ADMIN')];
    await refuses(path, ...others.map(({ auth }) => auth));
  });
});

describe('what an investigator can go on with', () => {
  const path = '/alerts/next';

  it('is the most serious alert that is theirs or nobody’s, and waits for nobody else', async () => {
    const meera = await staff('INVESTIGATOR');
    const arjun = await createUser('INVESTIGATOR');
    const { id: customer_id } = await customer('Karan Oberoi');
    const raise = async (
      level: 'MEDIUM' | 'HIGH' | 'CRITICAL',
      score: number,
      status: 'NEW' | 'IN_REVIEW' | 'PENDING_APPROVAL' | 'ESCALATED',
      assignee_id?: string,
    ) =>
      (
        await db
          .insertInto('alerts')
          .values({ customer_id, level, score, status, assignee_id, rule_codes: ['R01'] })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    const next = async () => (await read(meera.auth, path)).alert;

    await raise('CRITICAL', 100, 'IN_REVIEW', arjun.id);
    expect(await next()).toBeNull();

    const unclaimed = await raise('MEDIUM', 50, 'NEW');
    expect(await next()).toMatchObject({ id: unclaimed, assigneeId: null, caseId: null });

    const own = await raise('MEDIUM', 30, 'IN_REVIEW', meera.id);
    expect(await next()).toMatchObject({ id: own, assigneeId: meera.id });

    const serious = await raise('HIGH', 40, 'NEW');
    expect(await next()).toMatchObject({ id: serious });

    await raise('CRITICAL', 90, 'PENDING_APPROVAL', meera.id);
    expect(await next()).toMatchObject({ id: serious });

    const escalated = await raise('CRITICAL', 80, 'ESCALATED', meera.id);
    const opened = await db
      .insertInto('cases')
      .values({ customer_id, owner_id: meera.id, summary: 'Review the transfers.' })
      .returning(['id', 'number'])
      .executeTakeFirstOrThrow();
    await db
      .insertInto('case_alerts')
      .values({ case_id: opened.id, alert_id: escalated })
      .execute();
    expect(await next()).toMatchObject({
      id: escalated,
      customerName: 'Karan Oberoi',
      level: 'CRITICAL',
      score: 80,
      reported: false,
      caseId: opened.id,
      caseNumber: opened.number,
    });

    await db.updateTable('cases').set({ status: 'PENDING_APPROVAL' }).execute();
    expect(await next()).toMatchObject({ id: serious });
  });

  it('answers investigators only', async () => {
    const others = [await customer('Asha Rao'), await staff('TELLER'), await staff('SUPERVISOR')];
    await refuses(path, ...others.map(({ auth }) => auth));
  });
});

it('lists the requests that have waited longest first when asked to', async () => {
  const joseph = await staff('SUPERVISOR');
  const { id: requested_by } = await createUser('INVESTIGATOR');
  await db
    .insertInto('approvals')
    .values(
      ['2026-12-21', '2026-12-20', '2026-12-22'].map((day) => ({
        kind: 'CASE_CLOSURE' as const,
        resource_id: randomUUID(),
        requested_by,
        payload: '{}',
        reason: day,
        created_at: new Date(`${day}T06:00:00Z`),
      })),
    )
    .execute();
  const days = async (order: string) =>
    (await read(joseph.auth, `/approvals?status=PENDING${order}`)).items.map(
      ({ reason }: { reason: string }) => reason,
    );
  expect(await days('&order=oldest')).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  expect(await days('')).toEqual(['2026-12-22', '2026-12-21', '2026-12-20']);
});

it('tells the administrator about waiting rule changes and staff without two-step sign-in', async () => {
  const farah = await staff('ADMIN');
  const waiting = async () => (await read(farah.auth, '/rules')).changesWaiting;
  expect(await waiting()).toBe(0);
  const rules = await db.selectFrom('aml_rules').select('id').limit(2).execute();
  await db
    .insertInto('aml_rule_versions')
    .values(
      (['PENDING_APPROVAL', 'DRAFT'] as const).map((status, index) => ({
        rule_id: rules[index]!.id,
        version: 2,
        base_version: 1,
        params: '{}',
        points: 10,
        policy: 'ALWAYS' as const,
        enabled: true,
        status,
        author_id: farah.id,
      })),
    )
    .execute();
  expect(await waiting()).toBe(1);

  const [withPhone, halfway, left] = [
    await createUser('TELLER'),
    await createUser('INVESTIGATOR'),
    await createUser('SUPERVISOR'),
  ];
  await db
    .insertInto('two_step_sign_in')
    .values([
      { user_id: withPhone.id, secret: 'sealed', confirmed_at: new Date(), last_step: 1 },
      { user_id: halfway.id, secret: 'sealed' },
    ])
    .execute();
  await db.updateTable('users').set({ status: 'DISABLED' }).where('id', '=', left.id).execute();
  const listed = async (twoStep: string) =>
    (await read(farah.auth, `/admin/users?status=ACTIVE&twoStep=${twoStep}`)).items
      .map(({ id }: { id: string }) => id)
      .sort();
  expect(await listed('off')).toEqual([farah.id, halfway.id].sort());
  expect(await listed('on')).toEqual([withPhone.id]);
});
