import { evaluateTransaction } from '@cleartrail/core';
import { sql, type Expression, type Insertable, type Selectable } from 'kysely';
import type { BacktestHitsTable, BacktestRunsTable, Db, DbTransaction } from '../db/database';
import { loadRuleNetworkHistory } from './network';
import { readCustomerRisk } from './risk';
import { loadCustomerHistory } from './tasks';

export const MAX_BACKTEST_TRANSACTIONS = 100_000;
export const MAX_BACKTEST_DAYS = 90;

export async function countBacktestTransactions(
  db: DbTransaction,
  from: Date,
  through: Date | Expression<Date>,
) {
  const { total } = await db
    .selectFrom('transactions')
    .select((eb) => eb.fn.countAll<number>().as('total'))
    .where('posted_at', '>=', from)
    .where('posted_at', '<', through)
    // The bank makes refunds, so no rule checks them.
    .where('type', '!=', 'REFUND')
    .executeTakeFirstOrThrow();
  return total;
}

async function compareRules(trx: DbTransaction, run: Selectable<BacktestRunsTable>) {
  // A queued run covers history available at submission, including for today's date range.
  const cutoff = sql<Date>`least(${run.through_at}::timestamptz, (
    select created_at from backtest_runs where id = ${run.id}
  ))`;
  const transactions = await countBacktestTransactions(trx, run.from_at, cutoff);
  if (transactions > MAX_BACKTEST_TRANSACTIONS) {
    throw new RangeError('Transaction limit exceeded');
  }
  const groups = await trx
    .selectFrom('outbox_tasks as task')
    .innerJoin('transactions as txn', 'txn.id', 'task.transaction_id')
    .select('task.customer_id')
    .select((eb) => [
      eb.fn.max<number>('task.customer_seq').as('lastSequence'),
      eb.fn.agg<string[]>('array_agg', ['txn.id']).as('transactionIds'),
    ])
    .where('txn.posted_at', '>=', run.from_at)
    .where('txn.posted_at', '<', cutoff)
    .groupBy('task.customer_id')
    .orderBy('task.customer_id')
    .execute();

  const counts = { ADDED: 0, REMOVED: 0, UNCHANGED: 0 };
  const matches = new Map<string, { code: string; baseline: number; candidate: number }>();
  for (const rule of [...run.baseline, ...run.candidate]) {
    matches.set(rule.code, { code: rule.code, baseline: 0, candidate: 0 });
  }
  let evaluated = 0;
  const baselineNetworkId = run.baseline.find((rule) => rule.code === 'R09')?.versionId;
  const candidateNetworkId = run.candidate.find((rule) => rule.code === 'R09')?.versionId;
  for (const { customer_id: customerId, lastSequence, transactionIds } of groups) {
    const history = await loadCustomerHistory(trx, customerId, lastSequence);
    const inPeriod = new Set(transactionIds);
    const hits: Insertable<BacktestHitsTable>[] = [];
    for (const transaction of history) {
      if (!inPeriod.has(transaction.id)) continue;
      const risk = await readCustomerRisk(trx, customerId, new Date(transaction.postedAtMs));
      const baselineNetwork = await loadRuleNetworkHistory(trx, transaction, run.baseline);
      const candidateNetwork =
        baselineNetworkId === candidateNetworkId
          ? baselineNetwork
          : await loadRuleNetworkHistory(trx, transaction, run.candidate);
      const before = evaluateTransaction(transaction, risk, run.baseline, history, baselineNetwork);
      const after = evaluateTransaction(
        transaction,
        risk,
        run.candidate,
        history,
        candidateNetwork,
      );
      evaluated += 1;
      for (const hit of before.results) {
        const rule = matches.get(hit.code);
        if (hit.matched && rule) rule.baseline += 1;
      }
      for (const hit of after.results) {
        const rule = matches.get(hit.code);
        if (hit.matched && rule) rule.candidate += 1;
      }
      if (!before.alertRequired && !after.alertRequired) continue;
      const difference = !before.alertRequired
        ? 'ADDED'
        : !after.alertRequired
          ? 'REMOVED'
          : 'UNCHANGED';
      counts[difference] += 1;
      hits.push({
        run_id: run.id,
        customer_id: customerId,
        transaction_id: transaction.id,
        difference,
        baseline_score: before.score,
        candidate_score: after.score,
      });
      if (hits.length === 500) {
        await trx.insertInto('backtest_hits').values(hits).execute();
        hits.length = 0;
      }
    }
    if (hits.length) await trx.insertInto('backtest_hits').values(hits).execute();
  }
  return {
    transactions,
    evaluated,
    added: counts.ADDED,
    removed: counts.REMOVED,
    unchanged: counts.UNCHANGED,
    rules: [...matches.values()],
  };
}

export function processBacktest(db: Db) {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (trx) => {
      const run = await trx
        .selectFrom('backtest_runs')
        .selectAll()
        .where('status', '=', 'PENDING')
        .orderBy('created_at')
        .orderBy('id')
        .limit(1)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      if (!run) return null;
      await sql`savepoint backtest_work`.execute(trx);
      try {
        const summary = await compareRules(trx, run);
        await trx
          .updateTable('backtest_runs')
          .set({
            status: 'DONE',
            summary: JSON.stringify(summary),
            finished_at: new Date(),
          })
          .where('id', '=', run.id)
          .execute();
        return { id: run.id, status: 'DONE' as const };
      } catch (err) {
        await sql`rollback to savepoint backtest_work`.execute(trx);
        await trx
          .updateTable('backtest_runs')
          .set({
            status: 'FAILED',
            finished_at: new Date(),
            error:
              err instanceof RangeError
                ? 'The backtest exceeded its data limits.'
                : 'The backtest could not be completed.',
          })
          .where('id', '=', run.id)
          .execute();
        return { id: run.id, status: 'FAILED' as const };
      }
    });
}
