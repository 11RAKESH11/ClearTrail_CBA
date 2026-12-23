import {
  evaluateTransaction,
  type MonitoringTransaction,
  type TransactionEvaluation,
} from '@cleartrail/core';
import { sql, type Selectable } from 'kysely';
import { createHash } from 'node:crypto';
import { writeAudit } from '../audit/audit';
import type { Db, DbTransaction, Executor, OutboxTasksTable, Severity } from '../db/database';
import { loadRuleNetworkHistory } from './network';
import { customerRisk } from './risk';
import { loadActiveRules } from './rules';

const engineVersion = '1.0';
const severity: Severity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const alertWindowMs = 7 * 24 * 60 * 60 * 1000;
const maxAttempts = 5;

export async function loadCustomerHistory(
  db: Executor,
  customerId: string,
  throughSequence: number,
): Promise<MonitoringTransaction[]> {
  const rows = await db
    .selectFrom('outbox_tasks as task')
    .innerJoin('transactions as txn', 'txn.id', 'task.transaction_id')
    .innerJoin('accounts as source', 'source.id', 'txn.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'txn.target_account_id')
    .select([
      'txn.id',
      'task.customer_seq',
      'txn.posted_at',
      'txn.amount_paise',
      'txn.type',
      'txn.channel',
      'txn.purpose_code',
      'txn.source_account_id',
      'txn.target_account_id',
      'txn.external_bank_code',
      'txn.external_account_number',
      'source.customer_id as source_customer',
      'target.customer_id as target_customer',
    ])
    .where('task.customer_id', '=', customerId)
    .where('task.customer_seq', '<=', throughSequence)
    .orderBy('task.customer_seq')
    .execute();
  return rows.map((row) => {
    const from = row.source_customer === customerId;
    const to = row.target_customer === customerId;
    const payroll = row.channel === 'PAYROLL' || row.purpose_code === 'PAYROLL';
    let counterpartyId: string | undefined;
    if (row.type === 'TRANSFER' && row.source_customer && row.target_customer && from !== to) {
      counterpartyId = from ? row.target_account_id : row.source_account_id;
    } else if (row.type === 'PAYMENT' && row.external_bank_code && row.external_account_number) {
      const digest = createHash('sha256')
        .update(JSON.stringify([row.external_bank_code, row.external_account_number]))
        .digest('hex');
      counterpartyId = `external:${digest}`;
    }
    return {
      id: row.id,
      sequence: row.customer_seq,
      postedAtMs: row.posted_at.getTime(),
      amountPaise: row.amount_paise,
      type: row.type,
      direction: from ? (to ? 'BOTH' : 'OUT') : 'IN',
      customerInitiated: !payroll && (from || row.type === 'DEPOSIT'),
      payroll,
      ...(row.source_customer && row.target_customer
        ? {
            sourceAccountId: row.source_account_id,
            targetAccountId: row.target_account_id,
          }
        : {}),
      ...(counterpartyId ? { counterpartyId } : {}),
    };
  });
}

interface AlertCause {
  customerId: string;
  level: Severity;
  score: number;
  ruleCodes: string[];
  /** An open alert that already covers this, however long ago it was last active. */
  openAlertId?: string | null;
}

/** Makes others who raise alerts about this customer wait, so that all of them join one alert. */
export async function lockCustomerAlerts(trx: DbTransaction, customerId: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${customerId}, 8714))`.execute(trx);
}

/** Adds to the customer's open alert, or opens a new one when there is none from the last days. */
export async function raiseAlert(
  trx: DbTransaction,
  { customerId, level, score, ruleCodes, openAlertId }: AlertCause,
): Promise<{ id: string; created: boolean }> {
  const now = new Date();
  const active = await trx
    .selectFrom('alerts')
    .select(['id', 'status', 'level', 'score', 'rule_codes'])
    .where('customer_id', '=', customerId)
    .where('status', '!=', 'CLOSED')
    .where((eb) =>
      openAlertId
        ? eb('id', '=', openAlertId)
        : eb('last_activity_at', '>=', new Date(now.getTime() - alertWindowMs)),
    )
    .orderBy('last_activity_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (active) {
    await trx
      .updateTable('alerts')
      .set((eb) => ({
        status: active.status === 'PENDING_APPROVAL' ? 'IN_REVIEW' : active.status,
        level: severity.indexOf(level) > severity.indexOf(active.level) ? level : active.level,
        score: Math.max(score, active.score),
        rule_codes: [...new Set([...active.rule_codes, ...ruleCodes])].sort(),
        last_activity_at: now,
        version: eb('version', '+', 1),
      }))
      .where('id', '=', active.id)
      .execute();
    if (active.status === 'PENDING_APPROVAL') {
      await trx
        .updateTable('approvals')
        .set((eb) => ({
          status: 'CANCELLED',
          decision_reason: 'New evidence attached to the alert.',
          decided_at: now,
          version: eb('version', '+', 1),
        }))
        .where('kind', '=', 'ALERT_DISPOSITION')
        .where('resource_id', '=', active.id)
        .where('status', '=', 'PENDING')
        .execute();
    }
    return { id: active.id, created: false };
  }
  const previous = await trx
    .selectFrom('alerts')
    .select('id')
    .where('customer_id', '=', customerId)
    .where('status', '=', 'CLOSED')
    .orderBy('closed_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  const { id } = await trx
    .insertInto('alerts')
    .values({
      customer_id: customerId,
      level,
      score,
      rule_codes: [...ruleCodes].sort(),
      previous_alert_id: previous?.id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, created: true };
}

async function attachAlert(
  trx: DbTransaction,
  task: Selectable<OutboxTasksTable>,
  evaluationId: string,
  result: TransactionEvaluation,
) {
  const alert = await raiseAlert(trx, {
    customerId: task.customer_id,
    level: result.level,
    score: result.score,
    ruleCodes: result.results.filter((hit) => hit.matched).map((hit) => hit.code),
  });
  await trx
    .insertInto('alert_evaluations')
    .values({ alert_id: alert.id, evaluation_id: evaluationId })
    .execute();
  await writeAudit(trx, {
    actorId: null,
    action: alert.created ? 'alert.created' : 'alert.evidence_attached',
    resourceType: 'alert',
    resourceId: alert.id,
    metadata: { evaluationId },
  });
}

async function evaluateTask(trx: DbTransaction, task: Selectable<OutboxTasksTable>) {
  const history = await loadCustomerHistory(trx, task.customer_id, task.customer_seq);
  const transaction = history.at(-1);
  if (!transaction || transaction.id !== task.transaction_id)
    throw new Error('Missing task history');
  const rules = await loadActiveRules(trx);
  if (!rules.length) throw new Error('No active rule versions');
  const risk = await customerRisk(trx, task.customer_id, new Date());
  const network = await loadRuleNetworkHistory(trx, transaction, rules);
  const result = evaluateTransaction(transaction, risk, rules, history, network);
  const evaluation = await trx
    .insertInto('evaluations')
    .values({
      transaction_id: task.transaction_id,
      customer_id: task.customer_id,
      customer_seq: task.customer_seq,
      score: result.score,
      raw_points: result.rawPoints,
      context_points: result.contextPoints,
      floor: result.floor,
      level: result.level,
      alert_required: result.alertRequired,
      rule_set: JSON.stringify(rules),
      risk_context: JSON.stringify(risk),
      engine_version: engineVersion,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  if (result.results.length) {
    await trx
      .insertInto('evaluation_results')
      .values(
        result.results.map((rule) => ({
          evaluation_id: evaluation.id,
          rule_version_id: rule.versionId,
          code: rule.code,
          version: rule.version,
          matched: rule.matched,
          observed: JSON.stringify(rule.observed),
          threshold: JSON.stringify(rule.threshold),
          contributing_txn_ids: rule.contributingTxnIds,
          points: rule.points,
          floor: rule.floor,
          policy: rule.policy,
        })),
      )
      .execute();
  }
  if (result.alertRequired) await attachAlert(trx, task, evaluation.id, result);
}

/** Claims and handles one task per transaction. Delayed or locked tasks preserve customer order. */
export async function processEvaluationTask(db: Db, now = new Date()) {
  return db.transaction().execute(async (trx) => {
    const task = await trx
      .selectFrom('outbox_tasks as candidate')
      .selectAll()
      .where('candidate.status', '=', 'PENDING')
      .where('candidate.next_attempt_at', '<=', now)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('outbox_tasks as earlier')
              .select('earlier.id')
              .whereRef('earlier.customer_id', '=', 'candidate.customer_id')
              .whereRef('earlier.customer_seq', '<', 'candidate.customer_seq')
              .where('earlier.status', '=', 'PENDING'),
          ),
        ),
      )
      .orderBy('candidate.next_attempt_at')
      .orderBy('candidate.id')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();
    if (!task) return null;
    const lock = await sql<{ acquired: boolean }>`
      select pg_try_advisory_xact_lock(hashtextextended(${task.customer_id}, 8714)) as acquired
    `.execute(trx);
    if (!lock.rows[0]?.acquired) return null;

    await sql`savepoint evaluation_work`.execute(trx);
    const attempts = task.attempts + 1;
    try {
      await evaluateTask(trx, task);
      await trx
        .updateTable('outbox_tasks')
        .set({ status: 'DONE', attempts, last_error: null })
        .where('id', '=', task.id)
        .execute();
      return { id: task.id, attempts, status: 'DONE' as const };
    } catch (err) {
      await sql`rollback to savepoint evaluation_work`.execute(trx);
      const status = attempts >= maxAttempts ? 'FAILED' : 'PENDING';
      const errorClass = err instanceof Error ? err.name : 'Error';
      const nextAttempt = new Date(now.getTime() + 1000 * 2 ** attempts);
      await trx
        .updateTable('outbox_tasks')
        .set({
          status,
          attempts,
          last_error: errorClass,
          next_attempt_at: nextAttempt,
        })
        .where('id', '=', task.id)
        .execute();
      return { id: task.id, attempts, status, errorClass };
    }
  });
}
