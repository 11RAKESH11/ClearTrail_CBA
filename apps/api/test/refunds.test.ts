import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { runPipeline } from '../src/ml/pipeline';
import { db, resetDb } from './helpers';
import {
  api,
  app,
  check,
  customer,
  decide,
  pay,
  read,
  reason,
  report,
  staff,
  type Auth,
  type Customer,
} from './reported-payments';

beforeEach(resetDb);
afterAll(() => db.destroy());

const refund = (
  auth: Auth,
  paymentId: string,
  amountPaise: unknown,
  more: Record<string, unknown> = {},
) =>
  request(app)
    .post(`${api}/transactions/${paymentId}/refund-requests`)
    .set(auth)
    .send({ amountPaise, reason, ...more });

const setRestriction = ({ account }: Customer, restriction: 'NONE' | 'DEBIT' | 'FULL') =>
  db.updateTable('accounts').set({ restriction }).where('id', '=', account.id).execute();

async function balances(...people: Customer[]) {
  const rows = await db.selectFrom('accounts').select(['id', 'balance_paise']).execute();
  return people.map(({ account }) => rows.find(({ id }) => id === account.id)!.balance_paise);
}

const historyOf = async ({ auth, account }: Customer, query = '') =>
  (await read(auth, `/accounts/${account.id}/transactions${query}`)).items;

const refunds = () =>
  db
    .selectFrom('transactions')
    .select([
      'id',
      'channel',
      'amount_paise',
      'source_account_id',
      'target_account_id',
      'refund_of',
      'initiated_by',
    ])
    .where('type', '=', 'REFUND')
    .execute();

/** Asha reported a payment to Farhan, and what is left of the money is frozen in that account. */
async function reportedAndFrozen({ spent = 0 } = {}) {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const paymentId = await pay(asha, farhan, 60_000);
  if (spent) await pay(farhan, '01010101', spent);
  await report(asha.auth, paymentId).expect(201);
  await setRestriction(farhan, 'DEBIT');
  const alertId = (await read(investigator.auth, '/alerts')).items[0].id as string;
  const onAlert = async () => (await read(investigator.auth, `/alerts/${alertId}`)).reports[0];
  return { investigator, supervisor, asha, farhan, paymentId, alertId, onAlert };
}

it('gives the money back when a second member of staff agrees', async () => {
  const { investigator, supervisor, asha, farhan, paymentId, alertId, onAlert } =
    await reportedAndFrozen({ spent: 15_000 });
  expect((await onAlert()).payment).toMatchObject({
    fromAccount: `•••• ${asha.account.number.slice(-4)}`,
    refund: null,
  });

  const asked = await refund(investigator.auth, paymentId, 45_000).expect(202);
  expect(await balances(asha, farhan)).toEqual([40_000, 45_000]);
  expect((await onAlert()).payment.refund).toEqual({
    status: 'PENDING',
    amountPaise: 45_000,
    decisionReason: null,
    decidedAt: null,
  });

  // Whoever decides sees the payment and both sides of it.
  expect(await read(supervisor.auth, '/approvals?kind=PAYMENT_REFUND')).toMatchObject({
    total: 1,
    items: [
      {
        id: asked.body.id,
        status: 'PENDING',
        resourceId: paymentId,
        reason,
        payload: { amountPaise: 45_000, alertId },
        report: {
          reason: 'NOT_ME',
          sender: { name: 'Asha Rao' },
          payment: { amountPaise: 60_000 },
          receiver: {
            account: {
              holder: { name: 'Farhan Ali' },
              restriction: 'DEBIT',
              balancePaise: 45_000,
            },
          },
        },
      },
    ],
  });

  // Two clicks on the button move the money once.
  const clicks = await Promise.all([1, 2].map(() => decide(supervisor.auth, asked.body.id)));
  expect(clicks.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await balances(asha, farhan)).toEqual([85_000, 0]);
  const [posted, ...more] = await refunds();
  expect(more).toEqual([]);
  expect(posted).toEqual({
    id: expect.any(String),
    channel: 'BANK',
    amount_paise: 45_000,
    source_account_id: farhan.account.id,
    target_account_id: asha.account.id,
    refund_of: paymentId,
    initiated_by: investigator.id,
  });
  const entries = await db
    .selectFrom('ledger_entries')
    .select(['account_id', 'direction', 'amount_paise', 'balance_after_paise'])
    .where('transaction_id', '=', posted!.id)
    .orderBy('direction')
    .execute();
  expect(entries).toEqual([
    {
      account_id: asha.account.id,
      direction: 'CREDIT',
      amount_paise: 45_000,
      balance_after_paise: 85_000,
    },
    {
      account_id: farhan.account.id,
      direction: 'DEBIT',
      amount_paise: 45_000,
      balance_after_paise: 0,
    },
  ]);

  // The payment itself stays as it was, and nobody has lifted the freeze.
  expect(await onAlert()).toMatchObject({
    payment: {
      amountPaise: 60_000,
      refund: { status: 'APPROVED', amountPaise: 45_000, decidedAt: expect.any(String) },
    },
    receiver: { account: { restriction: 'DEBIT', balancePaise: 0, sentSincePaise: 15_000 } },
  });
  const again = await refund(investigator.auth, paymentId, 1).expect(409);
  expect(again.body.error.code).toBe('ALREADY_REFUNDED');

  const log = await db
    .selectFrom('audit_log')
    .select(['actor_id', 'action', 'resource_id', 'metadata'])
    .where('resource_type', 'in', ['transaction', 'approval'])
    .orderBy('seq')
    .execute();
  const approvalId = asked.body.id;
  expect(log.slice(-3)).toEqual([
    {
      actor_id: investigator.id,
      action: 'payment.refund_requested',
      resource_id: paymentId,
      metadata: { approvalId, amountPaise: 45_000 },
    },
    {
      actor_id: supervisor.id,
      action: 'transaction.posted',
      resource_id: posted!.id,
      metadata: { type: 'REFUND', refundOf: paymentId, approvalId },
    },
    {
      actor_id: supervisor.id,
      action: 'approval.approved',
      resource_id: approvalId,
      metadata: { kind: 'PAYMENT_REFUND', resourceId: paymentId },
    },
  ]);
});

it('shows a refund to both customers, and the report only to the one who made it', async () => {
  const { investigator, supervisor, asha, farhan, paymentId } = await reportedAndFrozen();
  const { body } = await refund(investigator.auth, paymentId, 50_000).expect(202);
  // A request is a promise to nobody.
  expect(await historyOf(asha)).toMatchObject([{ id: paymentId, refund: null }]);
  await decide(supervisor.auth, body.id).expect(200);

  for (const [person, direction, balanceAfterPaise] of [
    [asha, 'CREDIT', 90_000],
    [farhan, 'DEBIT', 10_000],
  ] as const) {
    const [back, payment, ...more] = await historyOf(person);
    expect(more).toEqual([]);
    const details = {
      id: back.id,
      type: 'REFUND',
      channel: 'BANK',
      amountPaise: 50_000,
      purposeCode: null,
      source: { label: 'Demo Bank account' },
      target: { label: 'Demo Bank account' },
      report: null,
      canReport: false,
      refund: null,
      refundOf: { id: paymentId, amountPaise: 60_000, postedAt: payment.postedAt },
    };
    expect(back).toMatchObject({ ...details, direction, balanceAfterPaise });
    expect(await read(person.auth, `/transactions/${back.id}`)).toMatchObject(details);
    expect(payment).toMatchObject({
      id: paymentId,
      type: 'TRANSFER',
      amountPaise: 60_000,
      report: person === asha ? { reason: 'NOT_ME' } : null,
      refund: { id: back.id, amountPaise: 50_000, postedAt: back.postedAt },
      refundOf: null,
    });
    expect(await historyOf(person, '?type=REFUND')).toMatchObject([{ id: back.id }]);
  }

  const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
  const statement = await request(app)
    .get(`${api}/accounts/${asha.account.id}/statement?from=${today}&to=${today}`)
    .set(asha.auth)
    .expect(200);
  const lines = statement.text.trimEnd().split('\r\n');
  expect(lines.at(-2)).toMatch(/,REFUND,.*,"",,500\.00,900\.00$/);
  expect(lines.at(-1)).toBe(',Closing balance,,,,,,900.00');
});

it('counts as nobody’s own activity, and keeps the scores and balances right', async () => {
  const teller = await staff('TELLER');
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const [asha, farhan] = [await customer('Asha Rao'), await customer('Farhan Ali')];
  // The scores compare every posting with the balances, so this money has to come from somewhere.
  await request(app)
    .post(`${api}/cash-transactions`)
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: asha.account.id,
      kind: 'DEPOSIT',
      amountPaise: 100_000,
      reference: randomUUID(),
    })
    .expect(201);
  const paymentId = await pay(asha, farhan, 60_000);
  await report(asha.auth, paymentId).expect(201);
  await setRestriction(farhan, 'DEBIT');
  await check();
  await runPipeline(db);

  const checks = async () => [
    await db.selectFrom('customers').select(['id', 'transaction_seq']).orderBy('id').execute(),
    await db.selectFrom('outbox_tasks').select('id').orderBy('id').execute(),
  ];
  const before = await checks();
  const { body } = await refund(investigator.auth, paymentId, 45_000).expect(202);
  await decide(supervisor.auth, body.id).expect(200);
  expect(await checks()).toEqual(before);

  const facts = () =>
    db
      .selectFrom('customer_daily_features')
      .select([
        'customer_id',
        'day',
        'postings',
        'money_in_paise',
        'money_out_paise',
        'largest_paise',
        'share_spent',
      ])
      .orderBy('customer_id')
      .orderBy('day')
      .execute();
  await pay(asha, '01010101', 34_000);
  await runPipeline(db);
  const daily = await facts();
  expect(daily.find((row) => row.customer_id === asha.id)).toMatchObject({
    postings: 3,
    money_in_paise: 100_000,
    money_out_paise: 94_000,
    // The refund is no income, but Asha could spend it.
    share_spent: 94_000 / 145_000,
  });
  expect(daily.find((row) => row.customer_id === farhan.id)).toMatchObject({
    postings: 1,
    money_out_paise: 0,
  });
  await runPipeline(db, { full: true });
  expect(await facts()).toEqual(daily);
});

it('refuses what cannot be refunded', async () => {
  const { investigator, asha, farhan, paymentId } = await reportedAndFrozen();
  const attempt = async (id: string, amountPaise: number) => {
    const { status, body } = await refund(investigator.auth, id, amountPaise);
    return [status, body.error?.code];
  };
  const unreported = await pay(asha, await customer('Priya Deshmukh'), 1_000);
  const outside = await pay(asha, '01010101', 1_000);
  await report(asha.auth, outside).expect(201);
  expect(await attempt(randomUUID(), 1_000)).toEqual([404, 'NOT_FOUND']);
  expect(await attempt(unreported, 1_000)).toEqual([422, 'NOT_REFUNDABLE']);
  expect(await attempt(outside, 1_000)).toEqual([422, 'NOT_REFUNDABLE']);
  expect(await attempt(paymentId, 60_001)).toEqual([422, 'LIMIT']);
  for (const wrong of [0, -1, 1.5, '1000', 500_000_001, undefined]) {
    await refund(investigator.auth, paymentId, wrong).expect(400);
  }
  for (const wrong of [
    { reason: 'Too short' },
    { reason: `${reason}\0` },
    { reason: 'x'.repeat(1_001) },
    { caseId: 'none' },
    { accountId: asha.account.id },
  ]) {
    await refund(investigator.auth, paymentId, 1_000, wrong).expect(400);
  }

  // The money has to be held first, and the account it came from has to be able to take it.
  await setRestriction(farhan, 'NONE');
  expect(await attempt(paymentId, 1_000)).toEqual([409, 'NOT_FROZEN']);
  await setRestriction(farhan, 'FULL');
  await setRestriction(asha, 'FULL');
  expect(await attempt(paymentId, 1_000)).toEqual([422, 'PAYMENT_NOT_COMPLETED']);
  // The customer's own lock stops money from leaving. It can still come in.
  await setRestriction(asha, 'DEBIT');
  expect(await attempt(paymentId, 1_000)).toEqual([202, undefined]);
  expect(await attempt(paymentId, 1_000)).toEqual([409, 'ALREADY_PENDING']);
  expect(await refunds()).toEqual([]);
});

it('looks at everything again when the supervisor decides', async () => {
  const { investigator, supervisor, asha, farhan, paymentId, onAlert } = await reportedAndFrozen();
  const { body } = await refund(investigator.auth, paymentId, 60_000).expect(202);
  await setRestriction(farhan, 'NONE');
  const open = await decide(supervisor.auth, body.id).expect(409);
  expect(open.body.error.code).toBe('NOT_FROZEN');
  await pay(farhan, '01010101', 15_000);
  await setRestriction(farhan, 'DEBIT');
  const spent = await decide(supervisor.auth, body.id).expect(422);
  expect(spent.body.error).toMatchObject({
    code: 'INSUFFICIENT_FUNDS',
    message: 'Only ₹450.00 is left in the account that received the money.',
  });
  expect(await balances(asha, farhan)).toEqual([40_000, 45_000]);

  // The supervisor sends the request back, and the investigator asks for what is left.
  await decide(supervisor.auth, body.id, 'RETURN').expect(200);
  expect((await onAlert()).payment.refund).toMatchObject({
    status: 'RETURNED',
    amountPaise: 60_000,
    decisionReason: 'Checked with the customer.',
  });
  const second = await refund(investigator.auth, paymentId, 45_000).expect(202);
  expect((await onAlert()).payment.refund).toMatchObject({ status: 'PENDING' });
  await decide(supervisor.auth, second.body.id).expect(200);
  expect(await balances(asha, farhan)).toEqual([85_000, 0]);
});

it('never pays out more than is left when two refunds are approved at the same moment', async () => {
  const { investigator, supervisor, asha, farhan, paymentId, onAlert } = await reportedAndFrozen({
    spent: 50_000,
  });
  const ravi = await customer('Ravi Kumar', 100_000);
  const other = await pay(ravi, farhan, 60_000);
  expect((await onAlert()).receiver.account.otherReports).toBe(0);
  await report(ravi.auth, other).expect(201);
  expect((await onAlert()).receiver.account.otherReports).toBe(1);

  // 70,000 is left, which is enough for either of them.
  const requests = [
    await refund(investigator.auth, paymentId, 60_000).expect(202),
    await refund(investigator.auth, other, 60_000).expect(202),
  ];
  const decided = await Promise.all(requests.map(({ body }) => decide(supervisor.auth, body.id)));
  expect(decided.map(({ status }) => status).sort()).toEqual([200, 422]);
  expect(decided.find(({ status }) => status === 422)!.body.error.code).toBe('INSUFFICIENT_FUNDS');
  const [first, second, left] = await balances(asha, ravi, farhan);
  expect(left).toBe(10_000);
  expect([first, second].sort((a, b) => a! - b!)).toEqual([40_000, 100_000]);

  // Only the payment that was not refunded still counts for the other one.
  const { reports } = await read(
    investigator.auth,
    `/alerts/${(await read(investigator.auth, '/alerts')).items[0].id}`,
  );
  const open = Object.fromEntries(
    reports.map((item: Awaited<ReturnType<typeof onAlert>>) => [
      item.payment.refund.status,
      item.receiver.account.otherReports,
    ]),
  );
  expect(open).toEqual({ APPROVED: 1, PENDING: 0 });
});

it('needs two different members of staff', async () => {
  const { investigator, supervisor, asha, farhan, paymentId } = await reportedAndFrozen();
  for (const person of [asha, farhan, await staff('TELLER'), await staff('ADMIN')]) {
    await refund(person.auth, paymentId, 1_000).expect(403);
  }
  const { body } = await refund(supervisor.auth, paymentId, 60_000).expect(202);
  const own = await decide(supervisor.auth, body.id).expect(403);
  expect(own.body.error.code).toBe('SELF_APPROVAL');
  await decide(investigator.auth, body.id).expect(403);
  expect(await balances(asha, farhan)).toEqual([40_000, 60_000]);
  await decide((await staff('SUPERVISOR')).auth, body.id).expect(200);
  expect(await balances(asha, farhan)).toEqual([100_000, 0]);
});

it('keeps a record in the case and its printed report', async () => {
  const { investigator, supervisor, farhan, paymentId, alertId } = await reportedAndFrozen();
  const openCase = async (customerId: string, closed = false) =>
    (
      await db
        .insertInto('cases')
        .values({
          customer_id: customerId,
          owner_id: investigator.id,
          summary: reason,
          ...(closed ? { status: 'CLOSED', outcome: 'INCONCLUSIVE', closed_at: new Date() } : {}),
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  const caseId = await openCase(farhan.id);
  await db.insertInto('case_alerts').values({ case_id: caseId, alert_id: alertId }).execute();
  const stranger = await openCase((await customer('Priya Deshmukh')).id);
  await refund(investigator.auth, paymentId, 45_000, { caseId: stranger }).expect(404);
  const closed = await openCase(farhan.id, true);
  await refund(investigator.auth, paymentId, 45_000, { caseId: closed }).expect(409);

  const printed = async () =>
    (await request(app).get(`${api}/cases/${caseId}/report`).set(investigator.auth).expect(200))
      .text;
  const first = await refund(investigator.auth, paymentId, 60_000, { caseId }).expect(202);
  await decide(supervisor.auth, first.body.id, 'RETURN').expect(200);
  const second = await refund(investigator.auth, paymentId, 45_000, { caseId }).expect(202);
  expect(await printed()).toContain('Refund of ₹450.00 waits for approval');
  await decide(supervisor.auth, second.body.id).expect(200);
  expect(await printed()).toMatch(/<br>Refunded ₹450\.00 · \d/);

  const { timeline } = await read(investigator.auth, `/cases/${caseId}`);
  expect(timeline.map(({ kind, body }: { kind: string; body: string }) => [kind, body])).toEqual([
    ['REFUND_REQUESTED', `Refund of ₹600.00 to Asha Rao requested. Approval ${first.body.id}.`],
    [
      'REFUND_REQUEST_RETURNED',
      `Refund of ₹600.00 to Asha Rao not approved. Approval ${first.body.id}.`,
    ],
    ['REFUND_REQUESTED', `Refund of ₹450.00 to Asha Rao requested. Approval ${second.body.id}.`],
    ['REFUND_APPROVED', `₹450.00 refunded to Asha Rao. Approval ${second.body.id}.`],
  ]);
});

it('cannot refund a payment twice, even if the code were wrong', async () => {
  const { investigator, asha, farhan, paymentId } = await reportedAndFrozen();
  const post = (change: { type?: 'TRANSFER'; channel?: 'ONLINE'; refund_of?: string | null }) =>
    db
      .insertInto('transactions')
      .values({
        type: 'REFUND',
        channel: 'BANK',
        amount_paise: 1_000,
        source_account_id: farhan.account.id,
        target_account_id: asha.account.id,
        initiated_by: investigator.id,
        refund_of: paymentId,
        ...change,
      })
      .execute();
  await expect(post({ refund_of: null })).rejects.toThrow('transactions_refund_check');
  await expect(post({ type: 'TRANSFER', channel: 'ONLINE' })).rejects.toThrow(
    'transactions_refund_check',
  );
  await expect(post({ channel: 'ONLINE' })).rejects.toThrow('transactions_bank_check');
  await post({});
  await expect(post({})).rejects.toThrow('transactions_refund_of_key');
});
