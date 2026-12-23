import { istDay } from '@cleartrail/core';
import { sql } from 'kysely';
import type { Db, DbTransaction, PipelineCheck } from '../db/database';
import { loadCustomerHistory } from '../monitoring/tasks';
import { buildDailyFeatures, FEATURE_VERSION, isoDay } from './daily-features';
import { featureColumns } from './feature-columns';
import { UnusualActivityModel, type Facts } from './model';
import { MODEL_VERSION } from './model-version';
import { RING_FINDER_VERSION } from './ring-finder';
import { saveRings } from './saved-rings';

/** Any fixed number works, as long as nothing else in the database uses it. */
const PIPELINE_LOCK = 7_314_001;
const BATCH_ROWS = 500;
let model: UnusualActivityModel | undefined;

export interface PipelineResult {
  runId: string;
  customersRead: number;
  postingsRead: number;
  rowsWritten: number;
  rowsScored: number;
  ringsFound: number;
  checks: PipelineCheck[];
}

/** Raised when the data fails a check. The run is recorded and nothing it calculated is saved. */
export class DataQualityError extends Error {
  constructor(readonly checks: PipelineCheck[]) {
    const failed = checks.filter((check) => !check.passed).map((check) => check.name);
    super(`Data checks failed: ${failed.join(', ')}.`);
  }
}

/**
 * Reads posted transactions, calculates daily facts per customer, checks them against the bank's
 * own balances, saves them and scores each new row. By default only customers with new postings are
 * read again. Then it looks for fraud rings, which needs every payment.
 *
 * The work is one database transaction: either every row is saved or none is. The run itself is
 * recorded separately, so failed runs stay visible.
 */
export async function runPipeline(db: Db, { full = false } = {}): Promise<PipelineResult> {
  return db.connection().execute(async (connection) => {
    const lock = await sql<{ held: boolean }>`
      select pg_try_advisory_lock(${PIPELINE_LOCK}) as held`.execute(connection);
    if (!lock.rows[0]?.held) throw new Error('The pipeline is already running.');
    try {
      // Holding the lock means no other run is active, so an unfinished one must have stopped.
      await connection
        .updateTable('pipeline_runs')
        .set({
          status: 'FAILED',
          error: 'The run stopped before finishing.',
          finished_at: sql`clock_timestamp()`,
        })
        .where('status', '=', 'RUNNING')
        .execute();
      const { id: runId } = await connection
        .insertInto('pipeline_runs')
        .values({ feature_version: FEATURE_VERSION, mode: full ? 'FULL' : 'INCREMENTAL' })
        .returning('id')
        .executeTakeFirstOrThrow();
      try {
        const result = await connection
          .transaction()
          .setIsolationLevel('repeatable read')
          .execute((trx) => refreshFeatures(trx, runId, full));
        await connection
          .updateTable('pipeline_runs')
          .set({
            status: 'SUCCEEDED',
            customers_read: result.customersRead,
            postings_read: result.postingsRead,
            rows_written: result.rowsWritten,
            rows_scored: result.rowsScored,
            finder_version: RING_FINDER_VERSION,
            rings_found: result.ringsFound,
            checks: JSON.stringify(result.checks),
            finished_at: sql`clock_timestamp()`,
          })
          .where('id', '=', runId)
          .execute();
        return { runId, ...result };
      } catch (err) {
        await connection
          .updateTable('pipeline_runs')
          .set({
            status: 'FAILED',
            error: err instanceof DataQualityError ? err.message : 'The run failed unexpectedly.',
            checks: JSON.stringify(err instanceof DataQualityError ? err.checks : []),
            finished_at: sql`clock_timestamp()`,
          })
          .where('id', '=', runId)
          .execute();
        throw err;
      }
    } finally {
      await sql`select pg_advisory_unlock(${PIPELINE_LOCK})`.execute(connection);
    }
  });
}

/** Both sides of every refund. They change balances, but are nobody's own activity. */
const refundEntries = sql`
  select accounts.customer_id, refund.posted_at,
    case entry.direction when 'CREDIT' then entry.amount_paise else -entry.amount_paise end as paise
  from transactions refund
  join ledger_entries entry on entry.transaction_id = refund.id
  join accounts on accounts.id = entry.account_id
  where refund.refund_of is not null
`;

async function refreshFeatures(trx: DbTransaction, runId: string, full: boolean) {
  if (full) {
    await trx
      .deleteFrom('customer_daily_features')
      .where('feature_version', '=', FEATURE_VERSION)
      .execute();
  }
  const { rows: customers } = await sql<{
    id: string;
    declared: number;
    openedAt: Date;
    lastSequence: number;
    savedSequence: number;
  }>`
    select c.id, c.declared_monthly_turnover_paise as declared, c.created_at as "openedAt",
      c.transaction_seq as "lastSequence", coalesce(saved.through_seq, 0) as "savedSequence"
    from customers c
    left join (
      select customer_id, max(through_seq) as through_seq
      from customer_daily_features
      where feature_version = ${FEATURE_VERSION}
      group by customer_id
    ) saved on saved.customer_id = c.id
    where c.transaction_seq > coalesce(saved.through_seq, 0)
    order by c.id
  `.execute(trx);

  const { rows: refunds } = await sql<{ customerId: string; postedAt: Date; paise: number }>`
    select customer_id as "customerId", posted_at as "postedAt", paise
    from (${refundEntries}) entries`.execute(trx);

  const problems = { gaps: 0, future: 0, notNumbers: 0 };
  const now = Date.now();
  let postingsRead = 0;
  let rowsWritten = 0;
  for (const customer of customers) {
    // The whole history is needed: usual amounts and first-time payees depend on earlier days.
    const history = await loadCustomerHistory(trx, customer.id, customer.lastSequence);
    postingsRead += history.length;
    if (
      history.length !== customer.lastSequence ||
      history.some((posting, index) => posting.sequence !== index + 1)
    ) {
      problems.gaps += 1;
      continue;
    }
    if (history.some((posting) => posting.postedAtMs > now)) problems.future += 1;

    const firstNew = history
      .slice(customer.savedSequence)
      .reduce((day, posting) => Math.min(day, istDay(posting.postedAtMs)), Infinity);
    const rows = buildDailyFeatures(history, {
      declaredMonthlyTurnoverPaise: customer.declared,
      accountOpenedAtMs: customer.openedAt.getTime(),
      refunds: refunds
        .filter(({ customerId }) => customerId === customer.id)
        .map(({ postedAt, paise }) => ({ postedAtMs: postedAt.getTime(), paise })),
    })
      .filter((row) => row.day >= firstNew)
      .map((row) => ({
        customer_id: customer.id,
        feature_version: FEATURE_VERSION,
        run_id: runId,
        ...featureColumns(row),
      }));
    if (
      rows.some((row) =>
        Object.values(row).some((value) => typeof value === 'number' && !Number.isFinite(value)),
      )
    ) {
      problems.notNumbers += 1;
      continue;
    }
    // Days from the first new posting onward are replaced, including a day that was part-finished.
    await trx
      .deleteFrom('customer_daily_features')
      .where('customer_id', '=', customer.id)
      .where('feature_version', '=', FEATURE_VERSION)
      .where('day', '>=', sql<Date>`${isoDay(firstNew)}::date`)
      .execute();
    for (let i = 0; i < rows.length; i += BATCH_ROWS) {
      await trx
        .insertInto('customer_daily_features')
        .values(rows.slice(i, i + BATCH_ROWS))
        .execute();
    }
    rowsWritten += rows.length;
  }

  const { rows: totals } = await sql<{ balances: number; postings: number; missing: number }>`
    with saved as (
      select customer_id, sum(money_in_paise - money_out_paise) as net, sum(postings) as postings
      from customer_daily_features
      where feature_version = ${FEATURE_VERSION}
      group by customer_id
    ), held as (
      select customer_id, sum(balance_paise) as balance
      from accounts where customer_id is not null
      group by customer_id
    ), refunded as (
      select customer_id, sum(paise) as net from (${refundEntries}) entries group by customer_id
    )
    select
      count(*) filter (
        where saved.net + coalesce(refunded.net, 0) is distinct from held.balance
      ) as balances,
      count(*) filter (where saved.postings is distinct from c.transaction_seq) as postings,
      count(*) filter (where saved.customer_id is null) as missing
    from customers c
    left join saved on saved.customer_id = c.id
    left join held on held.customer_id = c.id
    left join refunded on refunded.customer_id = c.id
    where c.transaction_seq > 0
  `.execute(trx);
  const total = totals[0]!;

  const check = (name: string, wrong: number, rule: string): PipelineCheck => ({
    name,
    passed: wrong === 0,
    detail:
      wrong === 0 ? rule : `${wrong} ${wrong === 1 ? 'customer fails' : 'customers fail'}: ${rule}`,
  });
  const checks = [
    check('no_missing_postings', problems.gaps, 'Posting numbers run from 1 without gaps.'),
    check('no_future_dates', problems.future, 'No posting is dated in the future.'),
    check('valid_numbers', problems.notNumbers, 'Every calculated value is a real number.'),
    check('all_customers_covered', total.missing, 'Every customer with postings has rows.'),
    check('every_posting_counted_once', total.postings, 'Saved rows count each posting once.'),
    check(
      'balances_match',
      total.balances,
      'Money in minus money out, with refunds, equals the account balances.',
    ),
  ];
  if (checks.some((item) => !item.passed)) throw new DataQualityError(checks);
  const rowsScored = await scoreNewRows(trx, runId);
  const ringsFound = await saveRings(trx, runId);
  return {
    customersRead: customers.length,
    postingsRead,
    rowsWritten,
    rowsScored,
    ringsFound,
    checks,
  };
}

/** Scores every saved row that has no score from the current model. */
async function scoreNewRows(trx: DbTransaction, runId: string) {
  const rows = await trx
    .selectFrom('customer_daily_features as facts')
    .selectAll('facts')
    .select(sql<string>`facts.day::text`.as('iso_day'))
    .where('facts.feature_version', '=', FEATURE_VERSION)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('anomaly_scores as s')
            .select('s.day')
            .whereRef('s.customer_id', '=', 'facts.customer_id')
            .whereRef('s.day', '=', 'facts.day')
            .where('s.model_version', '=', MODEL_VERSION),
        ),
      ),
    )
    .execute();
  if (!rows.length) return 0;
  model ??= UnusualActivityModel.load();
  for (let i = 0; i < rows.length; i += BATCH_ROWS) {
    const values = rows.slice(i, i + BATCH_ROWS).map((row) => {
      const { score, percentile, reasons } = model!.score(row as unknown as Facts);
      return {
        customer_id: row.customer_id,
        day: row.iso_day,
        feature_version: FEATURE_VERSION,
        model_version: MODEL_VERSION,
        run_id: runId,
        score,
        percentile,
        contributions: JSON.stringify(reasons),
      };
    });
    await trx.insertInto('anomaly_scores').values(values).execute();
  }
  return rows.length;
}

/**
 * True when there are postings or saved rows the pipeline has not handled yet, or this version of
 * the ring finder has never run.
 */
export async function hasNewWork(db: Db): Promise<boolean> {
  const { rows } = await sql<{ waiting: boolean }>`
    select exists (
      select 1 from customers c
      where c.transaction_seq > coalesce((
        select max(f.through_seq) from customer_daily_features f
        where f.customer_id = c.id and f.feature_version = ${FEATURE_VERSION}
      ), 0)
    ) or exists (
      select 1 from customer_daily_features f
      where f.feature_version = ${FEATURE_VERSION} and not exists (
        select 1 from anomaly_scores s
        where s.customer_id = f.customer_id and s.day = f.day
          and s.model_version = ${MODEL_VERSION}
      )
    ) or not exists (
      select 1 from pipeline_runs
      where status = 'SUCCEEDED' and finder_version = ${RING_FINDER_VERSION}
    ) as waiting`.execute(db);
  return rows[0]!.waiting;
}
