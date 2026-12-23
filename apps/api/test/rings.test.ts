import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hasNewWork, runPipeline } from '../src/ml/pipeline';
import { RING_FINDER_VERSION, type RingGroup, type RingPayment } from '../src/ml/ring-finder';
import { matchRings } from '../src/ml/saved-rings';
import { auditActions, buildApp, createUser, db, resetDb, signIn } from './helpers';

const DAY = 86_400_000;
/** Noon in India on 1 March 2026. */
const START = Date.UTC(2026, 2, 1, 6, 30);
const app = buildApp();
const path = '/api/v1/rings';
const reason = 'The three accounts pass the same money round within a few hours.';

beforeEach(async () => {
  await resetDb();
  await sql`truncate pipeline_runs cascade`.execute(db);
});
afterAll(() => db.destroy());

type Person = { id: string; accountId: string; userId: string };

/** A small bank with ordinary customers. Money can be posted on any day, in rupees. */
async function openBank() {
  const internal = await db
    .selectFrom('accounts')
    .select(['id', 'number'])
    .where('customer_id', 'is', null)
    .execute();
  const accountOf = (number: string) => internal.find((account) => account.number === number)!.id;
  const people = new Map<string, Person>();

  async function person(name: string) {
    const known = people.get(name);
    if (known) return known;
    const { id: userId } = await createUser('CUSTOMER');
    await db.updateTable('users').set({ full_name: name }).where('id', '=', userId).execute();
    const { id } = await db
      .insertInto('customers')
      .values({
        user_id: userId,
        phone: '9000000001',
        occupation_code: 'SALARIED',
        declared_monthly_turnover_paise: 5_000_000,
        created_at: new Date(START),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { id: accountId } = await db
      .insertInto('accounts')
      .values({ customer_id: id, type: 'SAVINGS' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const opened = { id, accountId, userId };
    people.set(name, opened);
    return opened;
  }

  /** Posts a payment and updates the same records as the bank does. */
  async function pay(day: number, from: string, to: string, rupees: number) {
    const payer = from === 'cash' ? undefined : await person(from);
    const payee = to === 'outside' ? undefined : await person(to);
    const amount = rupees * 100;
    return db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('transactions')
        .values({
          type: !payer ? 'DEPOSIT' : payee ? 'TRANSFER' : 'PAYMENT',
          channel: payer ? 'ONLINE' : 'CASH',
          amount_paise: amount,
          source_account_id: payer?.accountId ?? accountOf('INTERNAL_CASH'),
          target_account_id: payee?.accountId ?? accountOf('INTERNAL_EXTERNAL'),
          initiated_by: (payer ?? payee)!.userId,
          reference: payer ? null : `TEST-${Math.random().toString(36).slice(2)}`,
          external_bank_code: payee ? null : 'HARBOR',
          external_account_number: payee ? null : '12345678',
          posted_at: new Date(START + day * DAY),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      for (const [side, change] of [
        [payer, -amount],
        [payee, amount],
      ] as const) {
        if (!side) continue;
        await trx
          .updateTable('accounts')
          .set((eb) => ({ balance_paise: eb('balance_paise', '+', change) }))
          .where('id', '=', side.accountId)
          .execute();
        const { transaction_seq } = await trx
          .updateTable('customers')
          .set((eb) => ({ transaction_seq: eb('transaction_seq', '+', 1) }))
          .where('id', '=', side.id)
          .returning('transaction_seq')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('outbox_tasks')
          .values({ transaction_id: id, customer_id: side.id, customer_seq: transaction_seq })
          .execute();
      }
      return id;
    });
  }

  for (let i = 0; i < 10; i += 1) {
    await pay(0, 'cash', `Customer ${i}`, 5_000);
    await pay(1 + i / 10, `Customer ${i}`, 'outside', 300 + i * 40);
  }
  return { person, pay };
}
type Bank = Awaited<ReturnType<typeof openBank>>;

/** Cash reaches the first person and is passed from hand to hand within hours. */
async function passAlong({ pay }: Bank, day: number, names: string[], rupees = 90_000) {
  const ids = [await pay(day, 'cash', names[0]!, rupees)];
  for (const [i, name] of names.entries()) {
    const next = names[i + 1];
    if (next) ids.push(await pay(day + 0.1 * (i + 1), name, next, rupees - 2_000 * (i + 1)));
  }
  return ids;
}

const savedRings = () =>
  db.selectFrom('rings').selectAll().orderBy('created_at').orderBy('id').execute();
async function staff(role: 'INVESTIGATOR' | 'SUPERVISOR' | 'TELLER') {
  const user = await createUser(role);
  return { id: user.id, ...(await signIn(app, user.email)) };
}
type Staff = Awaited<ReturnType<typeof staff>>;
const list = async (reader: Staff, query = {}) =>
  (await request(app).get(path).query(query).set(reader.auth).expect(200)).body;
const open = async (reader: Staff, id: string) =>
  (await request(app).get(`${path}/${id}`).set(reader.auth).expect(200)).body;

describe('saving rings', () => {
  it('saves a ring once, with its people, payments and hand-overs', async () => {
    const bank = await openBank();
    const ids = await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra', 'Dev']);
    expect(await runPipeline(db)).toMatchObject({ ringsFound: 1 });
    const [ring, ...others] = await savedRings();
    expect(others).toEqual([]);
    expect(ring).toMatchObject({
      finder_version: RING_FINDER_VERSION,
      payments: 3,
      moved_paise: 25_800_000,
      started_at: new Date(START + 40 * DAY),
      ended_at: new Date(START + 40.3 * DAY),
      merged_into: null,
      version: 1,
    });
    const reader = await staff('SUPERVISOR');
    const detail = await open(reader, ring!.id);
    expect(detail.members.map(({ name }: { name: string }) => name)).toEqual([
      'Asha',
      'Bilal',
      'Chitra',
      'Dev',
    ]);
    expect(detail.payments.map(({ id }: { id: string }) => id)).toEqual(ids);
    expect(
      detail.handovers.map((step: { receivedId: string; passedOnId: string }) => [
        step.receivedId,
        step.passedOnId,
      ]),
    ).toEqual([ids.slice(0, 2), ids.slice(1, 3), ids.slice(2, 4)]);

    // Nothing new was posted, so nothing changes.
    expect(await runPipeline(db, { full: true })).toMatchObject({ ringsFound: 1 });
    expect(await savedRings()).toEqual([ring]);
    const runs = await db.selectFrom('pipeline_runs').select(['finder_version', 'rings_found']);
    expect(await runs.execute()).toEqual([
      { finder_version: RING_FINDER_VERSION, rings_found: 1 },
      { finder_version: RING_FINDER_VERSION, rings_found: 1 },
    ]);
  });

  it('does not mistake a refund for money that was passed on', async () => {
    const bank = await openBank();
    const { pay, person } = bank;
    // Chitra paid Bilal earlier and gets it back. Without the refund, Bilal only received money.
    await pay(10, 'cash', 'Chitra', 90_000);
    const paymentId = await pay(39.9, 'Chitra', 'Bilal', 86_000);
    await passAlong(bank, 40, ['Asha', 'Bilal']);
    const [from, to] = [await person('Bilal'), await person('Chitra')];
    const amount = { amount_paise: 8_600_000 };
    const { id } = await db
      .insertInto('transactions')
      .values({
        ...amount,
        type: 'REFUND',
        channel: 'BANK',
        source_account_id: from.accountId,
        target_account_id: to.accountId,
        initiated_by: from.userId,
        refund_of: paymentId,
        posted_at: new Date(START + 40.2 * DAY),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const [side, direction, change] of [
      [from, 'DEBIT', -8_600_000],
      [to, 'CREDIT', 8_600_000],
    ] as const) {
      const { balance_paise } = await db
        .updateTable('accounts')
        .set((eb) => ({ balance_paise: eb('balance_paise', '+', change) }))
        .where('id', '=', side.accountId)
        .returning('balance_paise')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('ledger_entries')
        .values({
          ...amount,
          transaction_id: id,
          account_id: side.accountId,
          direction,
          balance_after_paise: balance_paise,
        })
        .execute();
    }
    expect(await runPipeline(db)).toMatchObject({ ringsFound: 0 });
  });

  it('keeps a ring after its payments have become too old to be found again', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    await runPipeline(db);
    const before = await savedRings();
    expect(before).toHaveLength(1);
    await bank.pay(140, 'Customer 1', 'outside', 250);
    expect(await runPipeline(db)).toMatchObject({ ringsFound: 0 });
    expect(await savedRings()).toEqual(before);
    expect((await list(await staff('SUPERVISOR'))).total).toBe(1);
  });

  it('makes one ring of two when a later payment ties them together', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra', 'Dev']);
    await passAlong(bank, 42, ['Esha', 'Farid', 'Gita'], 60_000);
    expect(await runPipeline(db)).toMatchObject({ ringsFound: 2 });
    const [large, small] = (await savedRings()).sort((a, b) => b.payments - a.payments);
    const reader = await staff('INVESTIGATOR');
    await request(app)
      .post(`${path}/${small!.id}/reviews`)
      .set(reader.auth)
      .send({ outcome: 'NOT_SUSPICIOUS', reason, version: 1 })
      .expect(201);
    await bank.pay(43, 'Dev', 'Hari', 30_000);
    await bank.pay(43.1, 'Hari', 'Esha', 29_000);
    expect(await runPipeline(db)).toMatchObject({ ringsFound: 1 });

    const { items, total } = await list(reader);
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({ id: large!.id, payments: 7 });
    expect(items[0].members).toHaveLength(8);
    // The review of the smaller ring is still shown, but the whole ring needs one of its own.
    expect(await open(reader, large!.id)).toMatchObject({
      ring: { toReview: true },
      reviews: [{ ringId: small!.id, outcome: 'NOT_SUSPICIOUS' }],
    });
    const pointer = await open(reader, small!.id);
    expect(pointer).toMatchObject({
      ring: { mergedInto: large!.id, toReview: false },
      members: [],
      payments: [],
    });
    await request(app)
      .post(`${path}/${small!.id}/reviews`)
      .set(reader.auth)
      .send({ outcome: 'INCONCLUSIVE', reason, version: pointer.ring.version })
      .expect(409);
  });

  it('asks the scoring job to run when this finder has never looked at the bank', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    await runPipeline(db);
    expect(await hasNewWork(db)).toBe(false);
    // As in a bank that was already scored before the finder was added.
    await db.updateTable('pipeline_runs').set({ finder_version: null }).execute();
    expect(await hasNewWork(db)).toBe(true);
  });
});

describe('matching groups with saved rings', () => {
  /** A group made of payments with these ids, passed from one to the next. */
  const group = (...ids: string[]): RingGroup => {
    const payments = ids.map((id) => ({ id }) as RingPayment);
    const handovers = payments
      .slice(1)
      .map((passedOn, i) => ({ customerId: '', received: payments[i]!, passedOn, evidence: 1 }));
    return {
      memberIds: [],
      strength: 1,
      trails: [{ handovers, memberIds: [], evidence: 1, startedAt: 0, endedAt: 0 }],
    };
  };
  const saved = (rings: Record<string, string>) =>
    new Map(Object.entries(rings).map(([id, payments]) => [id, new Set(payments)]));

  it('gives a new ring to a group that shares no payment', () => {
    const found = group('x', 'y');
    expect(matchRings(saved({ one: 'ab' }), [found])).toEqual({
      changed: [{ ringId: undefined, group: found }],
      merged: new Map(),
    });
  });

  it('changes a ring that gained a payment, and not one that only lost old ones', () => {
    const grown = group('a', 'b', 'c');
    const aged = group('n', 'o');
    const { changed } = matchRings(saved({ one: 'ab', two: 'mno' }), [grown, aged]);
    expect(changed).toEqual([{ ringId: 'one', group: grown }]);
  });

  it('keeps the ring with the larger part when a group comes apart', () => {
    const [large, small] = [group('a', 'b', 'c'), group('d', 'e')];
    const { changed, merged } = matchRings(saved({ one: 'abcde' }), [small, large]);
    expect(changed).toEqual([
      { ringId: undefined, group: small },
      { ringId: 'one', group: large },
    ]);
    expect(merged.size).toBe(0);
  });

  it('keeps the larger ring when two become one', () => {
    const both = group('a', 'b', 'c', 'd', 'e');
    const { changed, merged } = matchRings(saved({ small: 'de', large: 'abc' }), [both]);
    expect(changed).toEqual([{ ringId: 'large', group: both }]);
    expect(merged).toEqual(new Map([['small', 'large']]));
  });
});

describe('reviewing rings', () => {
  it('shows the strongest first and who has no alert yet, to investigation staff only', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    await passAlong(bank, 45, ['Dev', 'Esha', 'Farid', 'Gita'], 250_000);
    const investigator = await staff('INVESTIGATOR');
    expect(await list(investigator)).toEqual({ items: [], total: 0, checkedAt: null });
    await runPipeline(db);
    const bilal = await bank.person('Bilal');
    const alert = await db
      .insertInto('alerts')
      .values({ customer_id: bilal.id, level: 'HIGH', score: 70, rule_codes: ['R04'] })
      .returning('id')
      .executeTakeFirstOrThrow();

    const { items, total, checkedAt } = await list(investigator, { status: 'TO_REVIEW' });
    expect(total).toBe(2);
    expect(Date.parse(checkedAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(items[0].strength).toBeGreaterThan(items[1].strength);
    expect(items[0]).toMatchObject({ payments: 3, movedPaise: 73_800_000, toReview: true });
    expect(items[1].members).toEqual([
      { customerId: expect.any(String), name: 'Asha', hasAlert: false },
      { customerId: bilal.id, name: 'Bilal', hasAlert: true },
      { customerId: expect.any(String), name: 'Chitra', hasAlert: false },
    ]);
    const { items: mine } = await list(investigator, { customerId: bilal.id });
    expect(mine.map(({ id }: { id: string }) => id)).toEqual([items[1].id]);
    expect(await list(investigator, { page: 2, pageSize: 1 })).toMatchObject({
      items: [{ id: items[1].id }],
      total: 2,
    });

    const detail = await open(investigator, items[1].id);
    expect(detail.members.map((member: { latestAlert: unknown }) => member.latestAlert)).toEqual([
      null,
      expect.objectContaining({ id: alert.id, level: 'HIGH', status: 'NEW' }),
      null,
    ]);

    const teller = await staff('TELLER');
    await request(app).get(path).set(teller.auth).expect(403);
    await request(app).get(`${path}/${items[0].id}`).set(teller.auth).expect(403);
    await request(app).get(path).query({ status: 'OTHER' }).set(investigator.auth).expect(400);
    await request(app)
      .get(`${path}/${bilal.id}`)
      .set(investigator.auth)
      .expect(404)
      .expect(({ body }) => expect(body.error.message).toBe('Fraud ring not found.'));
  });

  it('keeps every review, and asks for a new one when more money is passed on', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    await runPipeline(db);
    const [investigator, supervisor] = [await staff('INVESTIGATOR'), await staff('SUPERVISOR')];
    const [{ id }] = (await list(investigator)).items;
    const review = (reviewer: Staff, body: object) =>
      request(app).post(`${path}/${id}/reviews`).set(reviewer.auth).send(body);
    const body = { outcome: 'INCONCLUSIVE', reason, version: 1 };
    await review(supervisor, body).expect(403);
    await review(investigator, { ...body, reason: 'Too short.' }).expect(400);
    await review(investigator, { ...body, version: 2 }).expect(409);
    await review(investigator, body).expect(201);

    expect(await list(investigator, { status: 'TO_REVIEW' })).toMatchObject({ total: 0 });
    expect((await list(supervisor, { status: 'REVIEWED' })).items).toEqual([
      expect.objectContaining({
        id,
        outcome: 'INCONCLUSIVE',
        reviewerName: 'Test investigator',
        toReview: false,
      }),
    ]);

    // Chitra passes the money on, so the ring grows and the page the investigator had is old.
    await bank.pay(40.4, 'Chitra', 'Dev', 85_000);
    await runPipeline(db);
    expect(await list(investigator, { status: 'REVIEWED' })).toMatchObject({ total: 0 });
    const detail = await open(investigator, id);
    expect(detail.ring).toMatchObject({ toReview: true, version: 2, payments: 3 });
    expect(detail.reviews).toEqual([
      expect.objectContaining({
        outcome: 'INCONCLUSIVE',
        reason,
        reviewerName: 'Test investigator',
      }),
    ]);
    await review(investigator, body).expect(409);
    await review(investigator, { ...body, outcome: 'SUSPICIOUS_SIMULATED', version: 2 }).expect(
      201,
    );
    const { ring, reviews } = await open(supervisor, id);
    expect(ring.toReview).toBe(false);
    expect(reviews.map(({ outcome }: { outcome: string }) => outcome)).toEqual([
      'SUSPICIOUS_SIMULATED',
      'INCONCLUSIVE',
    ]);
    const actions = await auditActions();
    expect(actions.filter((action) => action === 'ring.reviewed')).toHaveLength(2);
    expect(actions.filter((action) => action === 'ring.viewed')).toHaveLength(2);
  });

  it('changes no alert, case, rating or account', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    const investigator = await staff('INVESTIGATOR');
    const { id: customerId } = await bank.person('Asha');
    await db
      .insertInto('alerts')
      .values({ customer_id: customerId, level: 'HIGH', score: 70, rule_codes: ['R04'] })
      .execute();
    const snapshot = () =>
      Promise.all(
        (
          [
            'alerts',
            'cases',
            'customers',
            'accounts',
            'transactions',
            'evaluations',
            'outbox_tasks',
            'customer_risk_history',
            'approvals',
          ] as const
        ).map((table) => db.selectFrom(table).selectAll().orderBy('id').execute()),
      );
    const before = await snapshot();
    await runPipeline(db);
    const [{ id, version }] = (await db
      .selectFrom('rings')
      .select(['id', 'version'])
      .execute()) as [{ id: string; version: number }];
    await request(app)
      .post(`${path}/${id}/reviews`)
      .set(investigator.auth)
      .send({ outcome: 'SUSPICIOUS_SIMULATED', reason, version })
      .expect(201);
    expect(await snapshot()).toEqual(before);
  });

  it('can be pinned to the case of a customer in the ring, and stays as it was', async () => {
    const bank = await openBank();
    await passAlong(bank, 40, ['Asha', 'Bilal', 'Chitra']);
    await runPipeline(db);
    const investigator = await staff('INVESTIGATOR');
    const [{ id }] = (await list(investigator)).items;
    const openCase = async (name: string) => {
      const { id: customer_id } = await bank.person(name);
      return db
        .insertInto('cases')
        .values({ customer_id, owner_id: investigator.id, summary: 'Review the transfers.' })
        .returning(['id', 'number'])
        .executeTakeFirstOrThrow();
    };
    const [inside, outside] = [await openCase('Bilal'), await openCase('Customer 1')];
    const pin = (caseId: string) =>
      request(app)
        .post(`/api/v1/cases/${caseId}/evidence`)
        .set(investigator.auth)
        .send({ sourceType: 'RING', sourceId: id });
    await pin(outside.id).expect(404);
    const { body: pinned } = await pin(inside.id).expect(201);
    expect(pinned.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(pinned.snapshot).toMatchObject({
      ring: { id, finderVersion: RING_FINDER_VERSION, payments: 2 },
      members: [{ name: 'Asha', hasAlert: false }, { name: 'Bilal' }, { name: 'Chitra' }],
    });
    expect(pinned.snapshot.payments).toHaveLength(3);

    const casesOfBilal = async () => (await open(investigator, id)).members[1].openCases;
    expect(await casesOfBilal()).toEqual([
      expect.objectContaining({ number: inside.number, ownerId: investigator.id, pinned: true }),
    ]);
    await bank.pay(40.4, 'Chitra', 'Dev', 85_000);
    await runPipeline(db);
    // The ring has grown, so what was pinned is no longer the whole of it.
    expect(await casesOfBilal()).toEqual([expect.objectContaining({ pinned: false })]);
    const { body: item } = await request(app)
      .get(`/api/v1/cases/${inside.id}`)
      .set(investigator.auth)
      .expect(200);
    expect(item.evidence).toEqual([pinned]);
  });
});
