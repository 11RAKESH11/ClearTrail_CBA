import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { db, resetDb } from './helpers';
import {
  api,
  app,
  check,
  customer,
  decide,
  openAccount,
  pay,
  read,
  reason,
  report,
  restrict,
  restrictionOf,
  savePayee,
  staff,
  transfer,
  type Customer,
} from './reported-payments';

beforeEach(resetDb);
afterAll(() => db.destroy());

it('opens a high alert on the person who received the money, and the bell rings', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali', 5_000);
  const paymentId = await pay(asha, farhan);
  await check();
  expect(await read(investigator.auth, '/alerts')).toMatchObject({ total: 0 });

  const sent = await report(asha.auth, paymentId, { note: '  I was asleep at that time.  ' });
  expect(sent.status).toBe(201);
  // The customer hears about their own report, and nothing about an alert.
  expect(sent.body).toEqual({
    reason: 'NOT_ME',
    reportedAt: expect.any(String),
    lockedAccounts: 0,
  });

  const bell = await read(investigator.auth, '/alerts/updates');
  expect(bell).toMatchObject({
    unseen: 1,
    items: [{ customerName: 'Farhan Ali', level: 'HIGH', reported: true, isNew: true }],
  });
  const queue = await read(investigator.auth, '/alerts?rule=REPORTED');
  expect(queue).toMatchObject({
    total: 1,
    items: [{ customerName: 'Farhan Ali', status: 'NEW', ruleCodes: [], reported: true }],
  });

  const alertId = queue.items[0].id as string;
  const detail = await read(investigator.auth, `/alerts/${alertId}`);
  expect(detail.reports).toEqual([
    {
      id: expect.any(String),
      alertId,
      reason: 'NOT_ME',
      note: 'I was asleep at that time.',
      reportedAt: sent.body.reportedAt,
      sender: { id: asha.id, name: 'Asha Rao', accountsLocked: 0, restrictedAccounts: [] },
      payment: {
        id: paymentId,
        amountPaise: 20_000,
        postedAt: expect.any(String),
        fromAccount: `•••• ${asha.account.number.slice(-4)}`,
        refund: null,
      },
      receiver: {
        payeeName: 'Saved payee',
        bankCode: 'DEMO',
        accountNumber: `•••• ${farhan.account.number.slice(-4)}`,
        account: {
          id: farhan.account.id,
          type: 'SAVINGS',
          number: `•••• ${farhan.account.number.slice(-4)}`,
          restriction: 'NONE',
          closedAt: null,
          requestPending: false,
          holder: { id: farhan.id, name: 'Farhan Ali' },
          balancePaise: 25_000,
          sentSincePaise: 0,
          otherReports: 0,
        },
      },
    },
  ]);
  // The rules saw nothing odd in this payment. Their check is shown all the same.
  expect(detail.evaluations).toMatchObject([{ transactionId: paymentId, level: 'LOW' }]);
  expect(detail.timeline).toMatchObject([{ id: paymentId }]);
  expect(await read(investigator.auth, `/alerts/${alertId}/replay`)).toMatchObject({ match: true });

  const log = await db
    .selectFrom('audit_log')
    .select(['actor_id', 'action', 'resource_id', 'metadata'])
    .where('action', 'in', ['payment.reported', 'alert.created'])
    .orderBy('seq')
    .execute();
  expect(log).toEqual([
    {
      actor_id: asha.userId,
      action: 'payment.reported',
      resource_id: paymentId,
      metadata: { reason: 'NOT_ME', alertId, lockedAccounts: 0 },
    },
    {
      actor_id: null,
      action: 'alert.created',
      resource_id: alertId,
      metadata: { reportId: detail.reports[0].id },
    },
  ]);
});

it('locks the accounts at once, and only two members of staff can open them again', async () => {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const teller = await staff('TELLER');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const second = await openAccount(asha.id, 50_000);
  const frozen = await openAccount(asha.id, 50_000);
  const closed = await openAccount(asha.id);
  await db
    .updateTable('accounts')
    .set({ restriction: 'FULL' })
    .where('id', '=', frozen.id)
    .execute();
  await db
    .updateTable('accounts')
    .set({ closed_at: new Date() })
    .where('id', '=', closed.id)
    .execute();
  const payee = await savePayee(asha, farhan.account.number, 'DEMO');
  const { body } = await transfer(asha, payee, 20_000).expect(201);

  const sent = await report(asha.auth, body.transactionId, { lockAccounts: true }).expect(201);
  expect(sent.body.lockedAccounts).toBe(2);
  expect(
    await Promise.all([asha.account, second, frozen, closed].map(({ id }) => restrictionOf(id))),
  ).toEqual(['DEBIT', 'DEBIT', 'FULL', 'NONE']);

  // Money cannot leave online or at the counter, and still comes in.
  expect((await transfer(asha, payee, 100)).body.error.code).toBe('RESTRICTED');
  const cash = (kind: string) =>
    request(app)
      .post(`${api}/cash-transactions`)
      .set(teller.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ accountId: asha.account.id, kind, amountPaise: 100, reference: randomUUID() });
  expect((await cash('WITHDRAWAL')).body.error.code).toBe('RESTRICTED');
  await cash('DEPOSIT').expect(201);

  // The customer cannot open it again, and neither can someone who got into their account.
  await restrict(asha.auth, asha.account.id, 'NONE').expect(403);
  const [alert] = (await read(investigator.auth, '/alerts')).items;
  const detail = await read(investigator.auth, `/alerts/${alert.id}`);
  expect(detail.reports[0].sender).toMatchObject({
    accountsLocked: 2,
    restrictedAccounts: [
      { id: asha.account.id, restriction: 'DEBIT' },
      { id: second.id, restriction: 'DEBIT' },
      { id: frozen.id, restriction: 'FULL' },
    ],
  });
  const unlock = await restrict(investigator.auth, asha.account.id, 'NONE', alert.id).expect(202);
  expect((await transfer(asha, payee, 100)).status).toBe(422);
  await decide(supervisor.auth, unlock.body.id).expect(200);
  await transfer(asha, payee, 100).expect(201);
  expect(await restrictionOf(second.id)).toBe('DEBIT');

  const locks = await db
    .selectFrom('audit_log')
    .select(['actor_id', 'resource_id', 'metadata'])
    .where('action', '=', 'account.restriction_changed')
    .orderBy('seq')
    .execute();
  const change = { reportId: detail.reports[0].id, before: 'NONE', target: 'DEBIT' };
  expect(locks.slice(0, 2)).toEqual(
    [asha.account.id, second.id].sort().map((id) => ({
      actor_id: asha.userId,
      resource_id: id,
      metadata: change,
    })),
  );
});

it('lets staff stop the money before it moves on', async () => {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const priya = await customer('Priya Deshmukh');
  const paymentId = await pay(asha, farhan, 60_000);
  await pay(farhan, priya, 10_000);
  await report(asha.auth, paymentId).expect(201);

  const [alert] = (await read(investigator.auth, '/alerts')).items;
  const receiver = async () =>
    (await read(investigator.auth, `/alerts/${alert.id}`)).reports[0].receiver.account;
  expect(await receiver()).toMatchObject({ balancePaise: 50_000, sentSincePaise: 10_000 });

  // A report alone changes nothing for the person who was paid. Two people decide.
  await pay(farhan, '01010101', 5_000);
  const freeze = await restrict(investigator.auth, farhan.account.id, 'DEBIT', alert.id).expect(
    202,
  );
  expect(await receiver()).toMatchObject({ restriction: 'NONE', requestPending: true });
  await decide(supervisor.auth, freeze.body.id).expect(200);
  expect(await receiver()).toMatchObject({ restriction: 'DEBIT', requestPending: false });
  const payee = await savePayee(farhan, '01010102', 'HARBOR');
  expect((await transfer(farhan, payee, 1_000)).body.error.code).toBe('RESTRICTED');

  // The alert gives no reason to touch the account of someone who is not part of it.
  await restrict(investigator.auth, priya.account.id, 'DEBIT', alert.id).expect(404);
});

it('takes one report per payment, from its sender, about money sent to somebody else', async () => {
  const investigator = await staff('INVESTIGATOR');
  const teller = await staff('TELLER');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const priya = await customer('Priya Deshmukh');
  const paymentId = await pay(asha, farhan);
  const own = await transfer(asha, { targetAccountId: (await openAccount(asha.id)).id }, 1_000);
  const cash = await request(app)
    .post(`${api}/cash-transactions`)
    .set(teller.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      accountId: asha.account.id,
      kind: 'WITHDRAWAL',
      amountPaise: 100,
      reference: randomUUID(),
    });

  await report(farhan.auth, paymentId).expect(404);
  await report(priya.auth, paymentId).expect(404);
  await report(asha.auth, randomUUID()).expect(404);
  await report(investigator.auth, paymentId).expect(403);
  for (const { body } of [own, cash]) {
    const refused = await report(asha.auth, body.transactionId).expect(422);
    expect(refused.body.error.code).toBe('NOT_REPORTABLE');
  }
  for (const wrong of [
    { reason: 'OTHER' },
    { note: 'x'.repeat(1_001) },
    { note: 'a\0b' },
    { lockAccounts: 'yes' },
    { alertId: randomUUID() },
  ]) {
    await report(asha.auth, paymentId, wrong).expect(400);
  }

  // Two taps on the button are one report.
  const both = await Promise.all([
    report(asha.auth, paymentId, { reason: 'TRICKED', note: '' }),
    report(asha.auth, paymentId, { reason: 'TRICKED', note: '' }),
  ]);
  expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(both.find(({ status }) => status === 409)!.body.error.code).toBe('ALREADY_REPORTED');
  const stored = await db.selectFrom('payment_reports').select(['reason', 'note']).execute();
  expect(stored).toEqual([{ reason: 'TRICKED', note: null }]);
  expect((await read(investigator.auth, '/alerts')).total).toBe(1);
});

it('shows a report to the customer who sent it, and never to the person who was paid', async () => {
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const paymentId = await pay(asha, farhan);
  const seenBy = async (person: Customer) => {
    const { items } = await read(person.auth, `/accounts/${person.account.id}/transactions`);
    return [
      await read(person.auth, `/transactions/${paymentId}`),
      items.find(({ id }: { id: string }) => id === paymentId),
    ];
  };

  for (const view of await seenBy(asha)) {
    expect(view).toMatchObject({ canReport: true, report: null });
  }
  await report(asha.auth, paymentId, { reason: 'TRICKED', note: 'A caller lied to me.' });
  for (const view of await seenBy(asha)) {
    expect(view).toMatchObject({
      canReport: false,
      report: { reason: 'TRICKED', reportedAt: expect.any(String) },
    });
    expect(JSON.stringify(view)).not.toMatch(/alert|caller/i);
  }
  for (const view of await seenBy(farhan)) {
    expect(view).toMatchObject({ canReport: false, report: null });
  }
});

it('joins the open alert of the person who was paid, and stops it from being closed', async () => {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 100_000);
  const ravi = await customer('Ravi Kumar', 100_000);
  const farhan = await customer('Farhan Ali');
  const payments = [await pay(asha, farhan), await pay(ravi, farhan)];
  const { id: alertId } = await db
    .insertInto('alerts')
    .values({
      customer_id: farhan.id,
      assignee_id: investigator.id,
      status: 'IN_REVIEW',
      level: 'HIGH',
      score: 70,
      rule_codes: ['R07'],
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const closing = await request(app)
    .post(`${api}/alerts/${alertId}/disposition`)
    .set(investigator.auth)
    .send({ disposition: 'FALSE_POSITIVE', rationale: reason, version: 1 })
    .expect(202);

  // Two customers report the same person at the same moment.
  const [first, second] = await Promise.all([
    report(asha.auth, payments[0]!),
    report(ravi.auth, payments[1]!),
  ]);
  expect([first.status, second.status]).toEqual([201, 201]);
  const { items, total } = await read(investigator.auth, '/alerts');
  expect(total).toBe(1);
  expect(items[0]).toMatchObject({
    id: alertId,
    status: 'IN_REVIEW',
    level: 'HIGH',
    score: 70,
    ruleCodes: ['R07'],
    reported: true,
    version: 4,
  });
  await decide(supervisor.auth, closing.body.approvalId).expect(409);
  const { reports } = await read(investigator.auth, `/alerts/${alertId}`);
  expect(reports.map(({ sender }: { sender: { name: string } }) => sender.name).sort()).toEqual([
    'Asha Rao',
    'Ravi Kumar',
  ]);
});

it('shares one alert with the worker when both raise it at the same moment', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 500_000_000);
  const farhan = await customer('Farhan Ali');
  // Large enough for the rules to flag both sides.
  const paymentId = await pay(asha, farhan, 120_000_000);
  const [sent] = await Promise.all([report(asha.auth, paymentId), check()]);
  expect(sent.status).toBe(201);
  await check();
  const { items } = await read(investigator.auth, '/alerts');
  const alerts = (items as { customerName: string; ruleCodes: string[]; reported: boolean }[])
    .map(({ customerName, ruleCodes, reported }) => ({ customerName, ruleCodes, reported }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName));
  expect(alerts).toEqual([
    { customerName: 'Asha Rao', ruleCodes: expect.arrayContaining(['R01']), reported: true },
    { customerName: 'Farhan Ali', ruleCodes: expect.arrayContaining(['R07']), reported: true },
  ]);
});

it('opens a new alert when the earlier one about the same payment is closed', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const paymentId = await pay(asha, farhan);
  await check();
  const evaluation = await db
    .selectFrom('evaluations')
    .select('id')
    .where('customer_id', '=', farhan.id)
    .executeTakeFirstOrThrow();
  const { id: closedId } = await db
    .insertInto('alerts')
    .values({
      customer_id: farhan.id,
      status: 'CLOSED',
      disposition: 'FALSE_POSITIVE',
      closed_at: new Date(),
      level: 'MEDIUM',
      score: 40,
      rule_codes: ['R06'],
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('alert_evaluations')
    .values({ alert_id: closedId, evaluation_id: evaluation.id })
    .execute();

  await report(asha.auth, paymentId).expect(201);
  const { items } = await read(investigator.auth, '/alerts?open=true');
  expect(items).toMatchObject([{ status: 'NEW', level: 'HIGH', previousAlertId: closedId }]);
  const detail = await read(investigator.auth, `/alerts/${items[0].id}`);
  expect(detail.evaluations).toMatchObject([{ id: evaluation.id, transactionId: paymentId }]);
});

it('finds the alert that already covers the payment, however old it is', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const paymentId = await pay(asha, farhan);
  await check();
  const evaluations = await db.selectFrom('evaluations').select(['id', 'customer_id']).execute();
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  const alertFor = async (customerId: string) => {
    const { id } = await db
      .insertInto('alerts')
      .values({
        customer_id: customerId,
        level: 'MEDIUM',
        score: 40,
        rule_codes: ['R06'],
        created_at: monthAgo,
        last_activity_at: monthAgo,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('alert_evaluations')
      .values({
        alert_id: id,
        evaluation_id: evaluations.find((row) => row.customer_id === customerId)!.id,
      })
      .execute();
    return id;
  };
  const receiverAlert = await alertFor(farhan.id);
  const senderAlert = await alertFor(asha.id);

  await report(asha.auth, paymentId).expect(201);
  const { items, total } = await read(investigator.auth, '/alerts?rule=REPORTED');
  expect(total).toBe(2);
  expect(
    items.map(({ id, level, version }: { id: string; level: string; version: number }) => [
      id,
      level,
      version,
    ]),
  ).toEqual([
    [receiverAlert, 'HIGH', 2],
    [senderAlert, 'MEDIUM', 1],
  ]);
  // Whoever reviews the sender's own alert reads the report too.
  const { reports } = await read(investigator.auth, `/alerts/${senderAlert}`);
  expect(reports).toMatchObject([{ alertId: receiverAlert, payment: { id: paymentId } }]);
});

it('keeps the alert with the customer when the money went to another bank', async () => {
  const investigator = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao', 100_000);
  const paymentId = await pay(asha, '01010101');
  // Reported before the worker has looked at the payment.
  await report(asha.auth, paymentId).expect(201);
  const [alert] = (await read(investigator.auth, '/alerts')).items;
  expect(alert).toMatchObject({ customerId: asha.id, level: 'HIGH', reported: true });
  const before = await read(investigator.auth, `/alerts/${alert.id}`);
  expect(before.evaluations).toEqual([]);
  expect(before.reports[0].receiver).toEqual({
    payeeName: 'Saved payee',
    bankCode: 'HARBOR',
    accountNumber: '•••• 0101',
    account: null,
  });

  await check();
  expect(await read(investigator.auth, '/alerts')).toMatchObject({ total: 1 });
  const after = await read(investigator.auth, `/alerts/${alert.id}`);
  expect(after.evaluations).toMatchObject([{ transactionId: paymentId }]);
});

it('keeps freeze requests that are waiting in step with the lock', async () => {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const [toDebit, lifted] = [await openAccount(asha.id), await openAccount(asha.id)];
  await db
    .updateTable('accounts')
    .set({ restriction: 'DEBIT' })
    .where('id', '=', lifted.id)
    .execute();
  const paymentId = await pay(asha, farhan);
  const { id: caseId } = await db
    .insertInto('cases')
    .values({ customer_id: asha.id, owner_id: investigator.id, summary: reason })
    .returning('id')
    .executeTakeFirstOrThrow();
  const ask = async (accountId: string, target: string, about: { caseId?: string } = {}) =>
    (
      await request(app)
        .post(`${api}/accounts/${accountId}/restriction-requests`)
        .set(investigator.auth)
        .send({ target, reason, ...about })
        .expect(202)
    ).body.id as string;
  const requests = [
    await ask(asha.account.id, 'FULL'),
    await ask(toDebit.id, 'DEBIT'),
    await ask(lifted.id, 'NONE', { caseId }),
  ];

  await report(asha.auth, paymentId, { lockAccounts: true }).expect(201);
  const after = await db
    .selectFrom('approvals')
    .select(['id', 'status', 'version', 'payload'])
    .execute();
  expect(requests.map((id) => after.find((row) => row.id === id))).toMatchObject([
    { status: 'PENDING', version: 2, payload: { before: 'DEBIT', target: 'FULL' } },
    { status: 'CANCELLED', version: 2 },
    { status: 'CANCELLED', version: 2 },
  ]);
  const { timeline } = await read(investigator.auth, `/cases/${caseId}`);
  expect(timeline.map(({ kind }: { kind: string }) => kind)).toEqual([
    'RESTRICTION_REQUESTED',
    'RESTRICTION_CANCELLED',
  ]);

  // The stronger freeze can still be decided. The other accounts are ready for a new request.
  await decide(supervisor.auth, requests[0]!, 'APPROVE', 2).expect(200);
  expect(await restrictionOf(asha.account.id)).toBe('FULL');
  await ask(lifted.id, 'NONE');
});

it('carries a report into the case, its printed record and the dashboard', async () => {
  const investigator = await staff('INVESTIGATOR');
  const supervisor = await staff('SUPERVISOR');
  const asha = await customer('Asha Rao', 100_000);
  const farhan = await customer('Farhan Ali');
  const paymentId = await pay(asha, farhan);
  await check();
  await report(asha.auth, paymentId, { note: 'I never met <b>him</b>.' }).expect(201);
  const [alert] = (await read(investigator.auth, '/alerts')).items;
  await request(app)
    .post(`${api}/alerts/${alert.id}/assign`)
    .set(investigator.auth)
    .send({ assigneeId: investigator.id, version: alert.version })
    .expect(200);
  const { body: opened } = await request(app)
    .post(`${api}/cases`)
    .set(investigator.auth)
    .send({ alertIds: [alert.id], summary: reason })
    .expect(201);

  const detail = await read(investigator.auth, `/cases/${opened.id}`);
  expect(detail).toMatchObject({
    case: { customerName: 'Farhan Ali' },
    alerts: [{ id: alert.id, reported: true }],
    reports: [{ sender: { name: 'Asha Rao' }, payment: { id: paymentId } }],
    relatedEvidence: [{ transactionId: paymentId }],
  });
  const printed = await request(app)
    .get(`${api}/cases/${opened.id}/report`)
    .set(investigator.auth)
    .expect(200);
  expect(printed.text).toContain('Asha Rao');
  expect(printed.text).toContain('ESCALATED · Payment reported as fraud</li>');
  expect(printed.text).toContain('I did not make this payment');
  expect(printed.text).toContain('I never met &lt;b&gt;him&lt;/b&gt;.');

  const closure = await request(app)
    .post(`${api}/cases/${opened.id}/closure`)
    .set(investigator.auth)
    .send({ outcome: 'SUSPICIOUS_SIMULATED', rationale: reason, version: detail.case.version })
    .expect(202);
  await decide(supervisor.auth, closure.body.approvalId).expect(200);
  const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
  const overview = await read(supervisor.auth, `/analytics/overview?from=${today}&to=${today}`);
  expect(overview).toMatchObject({ confirmed: 1, suspiciousTransactions: 1 });

  // A confirmed case counts against the person who was paid, never against the customer who spoke up.
  const ratings = await Promise.all(
    [asha, farhan].map(async ({ id }) => {
      const { factors } = await read(supervisor.auth, `/customers/${id}/risk`);
      return factors.find(
        ({ factor }: { factor: string }) => factor === 'SUSPICIOUS_SIMULATED_CASE',
      ).points;
    }),
  );
  expect(ratings).toEqual([0, 3]);
});
