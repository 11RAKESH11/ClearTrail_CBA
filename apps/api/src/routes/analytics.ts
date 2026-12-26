import { CUSTOMER_RISK_RATINGS } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, Severity } from '../db/database';
import { AppError } from '../http/errors';
import { parse } from '../http/validate';
import { reportedByCustomer } from '../monitoring/payment-reports';

const DAY_MS = 86_400_000;
const periodSchema = z.strictObject({ from: z.iso.date(), to: z.iso.date() });
const overviewSchema = periodSchema.extend({ scope: z.enum(['all', 'mine']).default('all') });
const overviewViewSchema = overviewSchema.extend({
  section: z.enum(['activity', 'operations', 'evaluation']).optional(),
});
const detailSchema = overviewSchema.extend({
  metric: z.enum([
    'customers',
    'ratings',
    'freezes',
    'evaluations',
    'suspicious',
    'evaluated-transactions',
  ]),
  rating: z.enum(CUSTOMER_RISK_RATINGS).optional(),
  restriction: z.enum(['DEBIT', 'FULL']).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function period({ from, to }: z.infer<typeof periodSchema>) {
  const start = new Date(`${from}T00:00:00+05:30`);
  const days = (Date.parse(`${to}T00:00:00+05:30`) - start.getTime()) / DAY_MS + 1;
  if (days < 1 || days > 366) {
    throw new AppError(400, 'VALIDATION', 'Choose a period of 1 to 366 calendar days.');
  }
  return {
    from,
    to,
    start,
    end: new Date(start.getTime() + days * DAY_MS),
    days,
    /** Where the period of the same length begins that ends when this one starts. */
    before: new Date(start.getTime() - days * DAY_MS),
  };
}

export interface OverviewRow {
  totalCustomers: number;
  transactions: number;
  transactionValuePaise: number;
  transactionsEvaluated: number;
  alertsCreated: number;
  alertsClosed: number;
  falsePositives: number;
  confirmed: number;
  inconclusive: number;
  suspiciousTransactions: number;
  /** Payments that customers were warned about, and how many of those they did not make. */
  warnedPayments: number;
  stoppedPayments: number;
  openAlerts: Record<Severity, number>;
  alertAgeMedianSeconds: number | null;
  alertAgeP90Seconds: number | null;
  dispositionMedianSeconds: number | null;
  customerRatings: Record<'LOW' | 'MEDIUM' | 'HIGH', number>;
  alertsByLevel: Record<Severity, number>;
  frozenAccounts: { debit: number; full: number };
  evaluationLagP95Seconds: number | null;
  pendingEvaluations: number;
  unassignedAlerts: number;
  workload: { id: string; fullName: string; openAlerts: number; openCases: number }[];
  daily: { day: string; transactions: number; valuePaise: number; alerts: number }[];
  /** The same figures for the period of the same length that ended when this one started. */
  periodBefore: Pick<
    OverviewRow,
    'transactions' | 'transactionValuePaise' | 'alertsCreated' | 'dispositionMedianSeconds'
  >;
  /** Weekday 1 is Monday. A part of the day is four hours long, and part 0 starts at midnight. */
  busyTimes: { weekday: number; part: number; transactions: number; valuePaise: number }[];
  /** Rule codes, and REPORTED for what customers told the bank. An alert can have several. */
  alertReasons: { code: string; alerts: number }[];
}

function share(numerator: number, denominator: number): number | null {
  return denominator ? numerator / denominator : null;
}

function overviewSource(dates: ReturnType<typeof period>, mine: string | null) {
  const { from, start, end, days, before } = dates;
  const all = mine === null;
  const posted = (since: Date, until: Date) => sql`
      select t.id, t.posted_at, t.amount_paise
      from transactions t
      where t.posted_at >= ${since} and t.posted_at < ${until}
        and (${all} or exists (
          select 1 from accounts
          where accounts.id in (t.source_account_id, t.target_account_id)
            and customer_id in (select id from scoped_customers)
        ))`;
  const created = (since: Date, until: Date) => sql`
      select * from scoped_alerts where created_at >= ${since} and created_at < ${until}`;
  const closed = (since: Date, until: Date) => sql`
      select * from scoped_alerts
      where status = 'CLOSED' and closed_at >= ${since} and closed_at < ${until}`;
  return sql`
    with scoped_alerts as (
      select * from alerts where ${all} or assignee_id = ${mine}
    ), scoped_cases as (
      select * from cases where ${all} or owner_id = ${mine}
    ), scoped_customers as (
      select id, created_at from customers c where ${all}
         or exists (select 1 from scoped_alerts a where a.customer_id = c.id)
         or exists (select 1 from scoped_cases i where i.customer_id = c.id)
    ), period_alerts as (${created(start, end)}
    ), earlier_alerts as (${created(before, start)}
    ), open_alerts as (
      select * from scoped_alerts where status <> 'CLOSED'
    ), closed_alerts as (${closed(start, end)}
    ), earlier_closed_alerts as (${closed(before, start)}
    ), period_transactions as (${posted(start, end)}
    ), earlier_transactions as (${posted(before, start)}
    ), period_evaluations as (
      select e.id, e.transaction_id, e.customer_id, e.created_at,
        extract(epoch from (e.created_at - t.posted_at))::double precision as seconds
      from evaluations e join transactions t on t.id = e.transaction_id
      where e.created_at >= ${start} and e.created_at < ${end}
        and (${all} or e.customer_id in (select id from scoped_customers))
    ), current_ratings as (
      select distinct on (h.customer_id) h.customer_id, h.rating
      from customer_risk_history h join scoped_customers c on c.id = h.customer_id
      order by h.customer_id, h.created_at desc, h.id desc
    ), restricted_accounts as (
      select accounts.id, accounts.customer_id, accounts.number, accounts.restriction
      from accounts join scoped_customers on scoped_customers.id = accounts.customer_id
      where accounts.closed_at is null and accounts.restriction in ('DEBIT', 'FULL')
    ), suspicious_ids as (
      select evidence.id
      from closed_alerts a
      join alert_evaluations ae on ae.alert_id = a.id
      join evaluation_results r on r.evaluation_id = ae.evaluation_id and r.matched
      cross join lateral unnest(r.contributing_txn_ids) evidence(id)
      where a.disposition = 'CONFIRMED_SIMULATED'
      union
      select report.transaction_id
      from closed_alerts a join payment_reports report on report.alert_id = a.id
      where a.disposition = 'CONFIRMED_SIMULATED'
    ), period_warnings as (
      select warning.transaction_id
      from payment_warnings warning join accounts on accounts.id = warning.source_account_id
      where warning.created_at >= ${start} and warning.created_at < ${end}
        and (${all} or accounts.customer_id in (select id from scoped_customers))
    ), pending_evaluations as (
      select id from outbox_tasks
      where status = 'PENDING' and (${all} or customer_id in (select id from scoped_customers))
    ), alert_workload as (
      select assignee_id, count(*) as alerts from open_alerts group by assignee_id
    ), case_workload as (
      select owner_id, count(*) as cases from scoped_cases where status <> 'CLOSED' group by owner_id
    ), daily_transactions as (
      select (posted_at at time zone 'Asia/Kolkata')::date as day,
             count(*) as transactions, sum(amount_paise) as value_paise
      from period_transactions group by 1
    ), daily_alerts as (
      select (created_at at time zone 'Asia/Kolkata')::date as day, count(*) as alerts
      from period_alerts group by 1
    ), times as (
      select extract(isodow from local_time)::int as weekday,
             extract(hour from local_time)::int / 4 as part,
             count(*) as transactions, sum(amount_paise) as value_paise
      from (
        select posted_at at time zone 'Asia/Kolkata' as local_time, amount_paise
        from period_transactions
      ) moved
      group by 1, 2
    ), reasons as (
      select code, count(*) as alerts
      from (
        select id, unnest(rule_codes) as code from period_alerts
        union
        select id, 'REPORTED' from period_alerts as alerts where ${reportedByCustomer}
      ) found
      group by code
    ), days as (
      select ${from}::date + offsets.day as day
      from generate_series(0, ${days - 1}) as offsets(day)
    )`;
}

const timeToDecision = (alerts: 'closed_alerts' | 'earlier_closed_alerts') => sql`
      (select percentile_cont(0.5) within group (
         order by extract(epoch from (closed_at - created_at))
      ) from ${sql.table(alerts)})`;

async function calculateOverview(
  db: Db,
  dates: ReturnType<typeof period>,
  mine: string | null,
  section: z.infer<typeof overviewViewSchema>['section'],
) {
  const activity = sql`
      (select count(*) from scoped_customers where created_at < ${dates.end}) as "totalCustomers",
      (select count(*) from period_transactions) as transactions,
      (select coalesce(sum(amount_paise), 0)::bigint from period_transactions) as "transactionValuePaise",
      (select count(distinct transaction_id) from period_evaluations) as "transactionsEvaluated",
      (select count(*) from period_alerts) as "alertsCreated",
      (select count(*) from closed_alerts) as "alertsClosed",
      (select count(*) from closed_alerts where disposition = 'FALSE_POSITIVE') as "falsePositives",
      (select count(*) from closed_alerts where disposition = 'CONFIRMED_SIMULATED') as confirmed,
      (select count(*) from closed_alerts where disposition = 'INCONCLUSIVE') as inconclusive,
      (select count(*) from suspicious_ids) as "suspiciousTransactions",
      (select count(*) from period_warnings) as "warnedPayments",
      (select count(*) from period_warnings where transaction_id is null) as "stoppedPayments",
      ${timeToDecision('closed_alerts')} as "dispositionMedianSeconds",
      (select jsonb_build_object(
        'LOW', count(*) filter (where level = 'LOW'),
        'MEDIUM', count(*) filter (where level = 'MEDIUM'),
        'HIGH', count(*) filter (where level = 'HIGH'),
        'CRITICAL', count(*) filter (where level = 'CRITICAL')
      ) from period_alerts) as "alertsByLevel",
      (select jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'), 'transactions', coalesce(t.transactions, 0),
        'valuePaise', coalesce(t.value_paise, 0), 'alerts', coalesce(a.alerts, 0)
      ) order by d.day)
       from days d
       left join daily_transactions t on t.day = d.day
       left join daily_alerts a on a.day = d.day) as daily,
      jsonb_build_object(
        'transactions', (select count(*) from earlier_transactions),
        'transactionValuePaise', (select coalesce(sum(amount_paise), 0) from earlier_transactions),
        'alertsCreated', (select count(*) from earlier_alerts),
        'dispositionMedianSeconds', ${timeToDecision('earlier_closed_alerts')}
      ) as "periodBefore",
      (select coalesce(jsonb_agg(jsonb_build_object(
        'weekday', weekday, 'part', part, 'transactions', transactions, 'valuePaise', value_paise
      ) order by part, weekday), '[]'::jsonb) from times) as "busyTimes",
      (select coalesce(jsonb_agg(jsonb_build_object(
        'code', code, 'alerts', alerts
      ) order by alerts desc, code), '[]'::jsonb) from reasons) as "alertReasons"`;
  const operations = sql`
      (select jsonb_build_object(
        'LOW', count(*) filter (where level = 'LOW'),
        'MEDIUM', count(*) filter (where level = 'MEDIUM'),
        'HIGH', count(*) filter (where level = 'HIGH'),
        'CRITICAL', count(*) filter (where level = 'CRITICAL')
      ) from open_alerts) as "openAlerts",
      (select percentile_cont(0.5) within group (
         order by extract(epoch from (statement_timestamp() - created_at))
      ) from open_alerts) as "alertAgeMedianSeconds",
      (select percentile_cont(0.9) within group (
         order by extract(epoch from (statement_timestamp() - created_at))
      ) from open_alerts) as "alertAgeP90Seconds",
      (select jsonb_build_object(
        'LOW', count(*) filter (where rating = 'LOW'),
        'MEDIUM', count(*) filter (where rating = 'MEDIUM'),
        'HIGH', count(*) filter (where rating = 'HIGH')
      ) from current_ratings) as "customerRatings",
      (select jsonb_build_object(
        'debit', count(*) filter (where restriction = 'DEBIT'),
        'full', count(*) filter (where restriction = 'FULL')
      ) from restricted_accounts) as "frozenAccounts",
      (select count(*) from open_alerts where assignee_id is null) as "unassignedAlerts",
      (select coalesce(jsonb_agg(jsonb_build_object(
        'id', u.id, 'fullName', u.full_name,
        'openAlerts', coalesce(aw.alerts, 0), 'openCases', coalesce(cw.cases, 0)
      ) order by u.full_name, u.id), '[]'::jsonb)
       from users u
       left join alert_workload aw on aw.assignee_id = u.id
       left join case_workload cw on cw.owner_id = u.id
       where u.role = 'INVESTIGATOR' and (${mine === null} or u.id = ${mine})
         and (u.status = 'ACTIVE' or aw.alerts > 0 or cw.cases > 0)) as workload`;
  const evaluation = sql`
      (select percentile_cont(0.95) within group (order by seconds)
       from period_evaluations) as "evaluationLagP95Seconds",
      (select count(*) from pending_evaluations) as "pendingEvaluations"`;
  const selected = { activity, operations, evaluation };
  const result = await sql<OverviewRow>`
    ${overviewSource(dates, mine)}
    select ${section ? selected[section] : sql.join([activity, operations, evaluation])}
  `.execute(db);
  const row = result.rows[0]!;
  if (section === 'operations' || section === 'evaluation') return row;
  return {
    ...row,
    alertRate: share(row.alertsCreated, row.transactionsEvaluated),
    falsePositiveShare: share(row.falsePositives, row.alertsClosed),
  };
}

async function calculateDetails(
  db: Db,
  filters: z.infer<typeof detailSchema>,
  mine: string | null,
) {
  const dates = period(filters);
  const selections = {
    customers: sql`
      select c.id, u.full_name as "customerName", c.created_at as "recordedAt"
      from scoped_customers c join customers profile on profile.id = c.id
      join users u on u.id = profile.user_id
      where c.created_at < ${dates.end}`,
    ratings: sql`
      select r.customer_id as id, u.full_name as "customerName", r.rating
      from current_ratings r join customers c on c.id = r.customer_id
      join users u on u.id = c.user_id
      where ${filters.rating === undefined} or r.rating = ${filters.rating ?? null}`,
    freezes: sql`
      select a.id, u.full_name as "customerName", a.customer_id as "customerId",
        concat('•••• ', right(a.number, 4)) as "maskedAccount", a.restriction
      from restricted_accounts a join customers c on c.id = a.customer_id
      join users u on u.id = c.user_id
      where ${filters.restriction === undefined} or a.restriction = ${filters.restriction ?? null}`,
    evaluations: sql`
      select e.id, e.transaction_id as "transactionId", e.created_at as "recordedAt", e.seconds,
        u.full_name as "customerName"
      from period_evaluations e join customers c on c.id = e.customer_id
      join users u on u.id = c.user_id`,
    suspicious: sql`
      select t.id, t.type, t.posted_at as "recordedAt", t.amount_paise as "amountPaise"
      from suspicious_ids s join transactions t on t.id = s.id`,
    'evaluated-transactions': sql`
      select t.id, t.type, t.posted_at as "recordedAt", t.amount_paise as "amountPaise"
      from (select distinct transaction_id from period_evaluations) e
      join transactions t on t.id = e.transaction_id`,
  };
  const orders = {
    customers: sql`"customerName", id`,
    ratings: sql`"customerName", id`,
    freezes: sql`"customerName", id`,
    evaluations: sql`seconds desc, id`,
    suspicious: sql`"recordedAt" desc, id`,
    'evaluated-transactions': sql`"recordedAt" desc, id`,
  };
  const result = await sql<{ items: Record<string, unknown>[]; total: number }>`
    ${overviewSource(dates, mine)},
    records as (${selections[filters.metric]}),
    visible as (
      select * from records order by ${orders[filters.metric]}
      limit ${filters.pageSize} offset ${(filters.page - 1) * filters.pageSize}
    )
    select (select count(*) from records) as total,
      coalesce(jsonb_agg(to_jsonb(visible) order by ${orders[filters.metric]}), '[]'::jsonb) as items
    from visible
  `.execute(db);
  return result.rows[0]!;
}

interface ProductivityRow {
  code: string;
  version: number | null;
  alerts: number;
  dispositioned: number;
  confirmed: number;
  falsePositives: number;
}

async function calculateProductivity(db: Db, { start, end }: ReturnType<typeof period>) {
  const { rows } = await sql<ProductivityRow>`
    with hits as (
      select distinct a.id, r.code, r.version, a.created_at, a.closed_at, a.disposition, a.status
      from alerts a
      join alert_evaluations ae on ae.alert_id = a.id
      join evaluation_results r on r.evaluation_id = ae.evaluation_id and r.matched
      where (a.created_at >= ${start} and a.created_at < ${end})
         or (a.status = 'CLOSED' and a.closed_at >= ${start} and a.closed_at < ${end})
    ), counts as (
      select id, code, version, (created_at >= ${start} and created_at < ${end}) as opened,
        (status = 'CLOSED' and closed_at >= ${start} and closed_at < ${end}) as closed,
        disposition
      from hits
    )
    select code, version,
      count(distinct id) filter (where opened) as alerts,
      count(distinct id) filter (where closed) as dispositioned,
      count(distinct id) filter (where closed and disposition = 'CONFIRMED_SIMULATED') as confirmed,
      count(distinct id) filter (where closed and disposition = 'FALSE_POSITIVE') as "falsePositives"
    from counts
    group by grouping sets ((code), (code, version))
    order by code, version nulls first
  `.execute(db);
  return rows.map((row) => ({
    ...row,
    suspiciousShare: share(row.confirmed, row.dispositioned),
    falsePositiveShare: share(row.falsePositives, row.dispositioned),
  }));
}

export function analyticsRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  const inProgress = new Map<string, ReturnType<typeof calculateOverview>>();
  router.use(authenticate(db, tokens));
  router.get('/overview', requirePermission('monitoring.read'), async (req, res) => {
    const filters = parse(overviewViewSchema, req.query);
    const dates = period(filters);
    const mine = filters.scope === 'mine' ? authOf(req).userId : null;
    const key = JSON.stringify([dates.from, dates.to, mine, filters.section]);
    let calculation = inProgress.get(key);
    if (!calculation) {
      calculation = calculateOverview(db, dates, mine, filters.section).finally(() =>
        inProgress.delete(key),
      );
      inProgress.set(key, calculation);
    }
    const metrics = await calculation;
    res.json({ from: dates.from, to: dates.to, scope: filters.scope, ...metrics });
  });
  router.get('/details', requirePermission('monitoring.read'), async (req, res) => {
    const filters = parse(detailSchema, req.query);
    const mine = filters.scope === 'mine' ? authOf(req).userId : null;
    res.json(await calculateDetails(db, filters, mine));
  });
  router.get('/rules', requirePermission('rules.read'), async (req, res) => {
    const dates = period(parse(periodSchema, req.query));
    res.json({ from: dates.from, to: dates.to, items: await calculateProductivity(db, dates) });
  });
  return router;
}
