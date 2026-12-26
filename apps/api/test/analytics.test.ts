import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { buildApp, createUser, db, resetDb, signIn } from './helpers';
import { customer, openAccount, staff, type Customer } from './reported-payments';

const app = buildApp();
const start = new Date('2026-05-01T18:30:00Z');
const end = new Date('2026-05-02T18:30:00Z');
const period = { from: '2026-05-02', to: '2026-05-02' };

beforeEach(resetDb);
afterAll(() => db.destroy());

it('reports null ratios at zero and enforces separate analytics role permissions', async () => {
  const { auth: supervisor } = await signIn(app, (await createUser('SUPERVISOR')).email);
  const { auth: admin } = await signIn(app, (await createUser('ADMIN')).email);
  const { auth: investigator } = await signIn(app, (await createUser('INVESTIGATOR')).email);
  const overview = await request(app)
    .get('/api/v1/analytics/overview')
    .query(period)
    .set(supervisor)
    .expect(200);
  expect(overview.body).toMatchObject({
    transactions: 0,
    alertsCreated: 0,
    alertRate: null,
    falsePositiveShare: null,
    evaluationLagP95Seconds: null,
    daily: [{ day: period.from, transactions: 0, valuePaise: 0, alerts: 0 }],
    periodBefore: {
      transactions: 0,
      transactionValuePaise: 0,
      alertsCreated: 0,
      dispositionMedianSeconds: null,
    },
    busyTimes: [],
    alertReasons: [],
  });
  await request(app).get('/api/v1/analytics/overview').query(period).set(admin).expect(403);
  await request(app).get('/api/v1/analytics/rules').query(period).set(investigator).expect(403);
  await request(app).get('/api/v1/analytics/rules').query(period).set(admin).expect(200);
  await request(app)
    .get('/api/v1/analytics/overview')
    .query({ ...period, to: '2028-05-03' })
    .set(supervisor)
    .expect(400);
});

it('uses IST boundaries and counts the same confirmed alert once for each matched rule', async () => {
  const customerUser = await createUser('CUSTOMER');
  const investigator = await createUser('INVESTIGATOR');
  const otherInvestigator = await createUser('INVESTIGATOR');
  const { auth: reviewer } = await signIn(app, investigator.email);
  const { auth: other } = await signIn(app, otherInvestigator.email);
  const { auth: supervisor } = await signIn(app, (await createUser('SUPERVISOR')).email);
  const customer = await db
    .insertInto('customers')
    .values({
      user_id: customerUser.id,
      phone: '9000000001',
      occupation_code: 'SALARIED',
      declared_monthly_turnover_paise: 0,
      created_at: start,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const source = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'SAVINGS' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const target = await db
    .insertInto('accounts')
    .values({ customer_id: customer.id, type: 'CURRENT' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const transactions = await db
    .insertInto('transactions')
    .values(
      [new Date(start.getTime() - 1), start, end].map((posted_at) => ({
        type: 'TRANSFER' as const,
        channel: 'ONLINE' as const,
        amount_paise: 10_000,
        source_account_id: source.id,
        target_account_id: target.id,
        purpose_code: 'OTHER' as const,
        initiated_by: customerUser.id,
        posted_at,
      })),
    )
    .returning('id')
    .execute();
  const posted = transactions[1]!;
  const evaluatedAt = new Date(start.getTime() + 1_250);
  const evaluation = await db
    .insertInto('evaluations')
    .values({
      transaction_id: posted.id,
      customer_id: customer.id,
      customer_seq: 1,
      raw_points: 90,
      score: 90,
      context_points: 0,
      level: 'CRITICAL',
      alert_required: true,
      rule_set: '[]',
      risk_context: '{}',
      engine_version: 'test',
      created_at: evaluatedAt,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const rules = await db
    .selectFrom('aml_rule_versions')
    .innerJoin('aml_rules', 'aml_rules.id', 'aml_rule_versions.rule_id')
    .select([
      'aml_rule_versions.id',
      'aml_rules.code',
      'aml_rule_versions.version',
      'aml_rule_versions.points',
    ])
    .where('aml_rules.code', 'in', ['R01', 'R03'])
    .where('aml_rule_versions.status', '=', 'ACTIVE')
    .execute();
  expect(rules).toHaveLength(2);
  await db
    .insertInto('evaluation_results')
    .values(
      rules.map((rule) => ({
        evaluation_id: evaluation.id,
        rule_version_id: rule.id,
        code: rule.code,
        version: rule.version,
        matched: true,
        observed: '{}',
        threshold: '{}',
        contributing_txn_ids: [posted.id],
        points: rule.points,
        floor: 'HIGH' as const,
        policy: 'ALWAYS' as const,
      })),
    )
    .execute();
  const alert = await db
    .insertInto('alerts')
    .values({
      customer_id: customer.id,
      status: 'CLOSED',
      level: 'CRITICAL',
      score: 90,
      rule_codes: ['R01', 'R03'],
      assignee_id: investigator.id,
      disposition: 'CONFIRMED_SIMULATED',
      created_at: evaluatedAt,
      closed_at: new Date(evaluatedAt.getTime() + 10_000),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('alert_evaluations')
    .values({ alert_id: alert.id, evaluation_id: evaluation.id })
    .execute();
  const dashboard = await request(app)
    .get('/api/v1/analytics/overview')
    .query({ ...period, scope: 'mine' })
    .set(reviewer)
    .expect(200);
  expect(dashboard.body).toMatchObject({
    totalCustomers: 1,
    transactions: 1,
    transactionValuePaise: 10_000,
    transactionsEvaluated: 1,
    alertsCreated: 1,
    alertsClosed: 1,
    alertRate: 1,
    suspiciousTransactions: 1,
    confirmed: 1,
    dispositionMedianSeconds: 10,
    evaluationLagP95Seconds: 1.25,
    daily: [{ day: period.from, transactions: 1, valuePaise: 10_000, alerts: 1 }],
  });
  const myOther = await request(app)
    .get('/api/v1/analytics/overview')
    .query({ ...period, scope: 'mine' })
    .set(other)
    .expect(200);
  expect(myOther.body).toMatchObject({ totalCustomers: 0, transactions: 0, alertsCreated: 0 });
  const underlying = await request(app)
    .get('/api/v1/transactions')
    .query({ ...period, scope: 'mine' })
    .set(reviewer)
    .expect(200);
  expect(underlying.body).toMatchObject({ total: 1, items: [{ id: posted.id }] });
  const partial = await request(app)
    .get('/api/v1/analytics/overview')
    .query({ ...period, scope: 'mine', section: 'evaluation' })
    .set(reviewer)
    .expect(200);
  expect(partial.body.evaluationLagP95Seconds).toBe(1.25);
  const getDetail = (metric: string, auth = reviewer) =>
    request(app)
      .get('/api/v1/analytics/details')
      .query({ ...period, scope: 'mine', metric })
      .set(auth)
      .expect(200);
  const suspicious = await getDetail('suspicious');
  expect(suspicious.body).toMatchObject({ total: 1, items: [{ id: posted.id }] });
  const recorded = await getDetail('evaluations');
  expect(recorded.body).toMatchObject({
    total: 1,
    items: [{ transactionId: posted.id, seconds: 1.25 }],
  });
  expect((await getDetail('customers', other)).body).toEqual({ total: 0, items: [] });
  const productivity = await request(app)
    .get('/api/v1/analytics/rules')
    .query(period)
    .set(supervisor)
    .expect(200);
  expect(
    productivity.body.items.map(
      (row: { code: string; version: number | null; alerts: number; suspiciousShare: number }) => [
        row.code,
        row.version,
        row.alerts,
        row.suspiciousShare,
      ],
    ),
  ).toEqual([
    ['R01', null, 1, 1],
    ['R01', 1, 1, 1],
    ['R03', null, 1, 1],
    ['R03', 1, 1, 1],
  ]);
});

it('compares with the period before, and tells when money moved and why alerts came', async () => {
  const { id: investigatorId, auth } = await staff('INVESTIGATOR');
  const asha = await customer('Asha Rao');
  const ravi = await customer('Ravi Kumar');
  const savings = {
    [asha.id]: (await openAccount(asha.id)).id,
    [ravi.id]: (await openAccount(ravi.id)).id,
  };
  const indian = (time: string) => new Date(`2026-05-${time}+05:30`);
  const move = (who: Customer, time: string, amount_paise: number) =>
    db
      .insertInto('transactions')
      .values({
        type: 'TRANSFER',
        channel: 'ONLINE',
        amount_paise,
        source_account_id: who.account.id,
        target_account_id: savings[who.id]!,
        purpose_code: 'OTHER',
        initiated_by: who.userId,
        posted_at: indian(time),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
  const raise = (who: Customer, rule_codes: string[], time: string, closed?: string) =>
    db
      .insertInto('alerts')
      .values({
        customer_id: who.id,
        level: 'HIGH',
        score: 60,
        rule_codes,
        created_at: indian(time),
        ...(who === asha && { assignee_id: investigatorId }),
        ...(closed
          ? { status: 'CLOSED', disposition: 'FALSE_POSITIVE', closed_at: indian(closed) }
          : { status: who === asha ? 'IN_REVIEW' : 'NEW' }),
      })
      .returning('id')
      .executeTakeFirstOrThrow();

  // The period is Monday 4 and Tuesday 5 May. The two days before are 2 and 3 May.
  await move(asha, '01T23:59:59.999', 1);
  await move(asha, '02T00:00:00', 500);
  await move(ravi, '03T23:59:59.999', 700);
  await move(asha, '04T00:00:00', 1_000);
  await move(ravi, '04T08:00:00', 3_000);
  await move(asha, '04T11:59:59.999', 2_000);
  const reported = await move(ravi, '05T20:00:00', 4_000);
  await move(ravi, '06T00:00:00', 9_000);
  await raise(ravi, ['R02'], '03T10:00:00', '03T11:00:00');
  await raise(asha, ['R01', 'R07'], '04T10:00:00', '05T12:00:00');
  const told = await raise(ravi, ['R07'], '05T20:30:00');
  await db
    .insertInto('payment_reports')
    .values({
      transaction_id: reported.id,
      customer_id: ravi.id,
      alert_id: told.id,
      reason: 'TRICKED',
      accounts_locked: 0,
    })
    .execute();

  const days = { from: '2026-05-04', to: '2026-05-05' };
  const read = async (path: string, query: object) =>
    (
      await request(app)
        .get(`/api/v1${path}`)
        .query({ ...days, ...query })
        .set(auth)
        .expect(200)
    ).body;
  const activity = await read('/analytics/overview', { section: 'activity' });
  expect(activity).toMatchObject({
    transactions: 4,
    transactionValuePaise: 10_000,
    alertsCreated: 2,
    dispositionMedianSeconds: 26 * 3_600,
    periodBefore: {
      transactions: 2,
      transactionValuePaise: 1_200,
      alertsCreated: 1,
      dispositionMedianSeconds: 3_600,
    },
    busyTimes: [
      { weekday: 1, part: 0, transactions: 1, valuePaise: 1_000 },
      { weekday: 1, part: 2, transactions: 2, valuePaise: 5_000 },
      { weekday: 2, part: 5, transactions: 1, valuePaise: 4_000 },
    ],
    alertReasons: [
      { code: 'R07', alerts: 2 },
      { code: 'R01', alerts: 1 },
      { code: 'REPORTED', alerts: 1 },
    ],
  });
  // Each number leads to the alert queue, which has to show just as many.
  for (const { code, alerts } of activity.alertReasons) {
    expect((await read('/alerts', { rule: code })).total).toBe(alerts);
  }

  expect(await read('/analytics/overview', { section: 'activity', scope: 'mine' })).toMatchObject({
    transactions: 2,
    periodBefore: {
      transactions: 1,
      transactionValuePaise: 500,
      alertsCreated: 0,
      dispositionMedianSeconds: null,
    },
    busyTimes: [
      { weekday: 1, part: 0, transactions: 1, valuePaise: 1_000 },
      { weekday: 1, part: 2, transactions: 1, valuePaise: 2_000 },
    ],
    alertReasons: [
      { code: 'R01', alerts: 1 },
      { code: 'R07', alerts: 1 },
    ],
  });
});
