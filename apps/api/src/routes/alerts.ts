import { hasPermission } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, DbTransaction } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { alertScore } from '../ml/alert-score';
import { reportedByCustomer, reportedPayments } from '../monitoring/payment-reports';
import { alertDispositions } from './approvals';
import { reassignEscalatedCase } from './cases';

const alertStatuses = ['NEW', 'IN_REVIEW', 'PENDING_APPROVAL', 'ESCALATED', 'CLOSED'] as const;
const severityLevels = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const dateFilter = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const filterSchema = z.strictObject({
  status: z.enum(alertStatuses).optional(),
  open: z.literal('true').optional(),
  disposition: z.enum(['FALSE_POSITIVE', 'INCONCLUSIVE', 'CONFIRMED_SIMULATED']).optional(),
  dateField: z.enum(['created', 'closed']).default('created'),
  level: z.enum(severityLevels).optional(),
  rule: z.union([z.string().regex(/^R0[1-9]$/), z.literal('REPORTED')]).optional(),
  assignee: z.union([z.uuid(), z.literal('UNASSIGNED')]).optional(),
  customer: z.uuid().optional(),
  from: dateFilter.optional(),
  to: dateFilter.optional(),
  sort: z.enum(['priority', 'unusual']).default('priority'),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const assignSchema = z.strictObject({ assigneeId: z.uuid(), version: z.int().min(1) });
const dispositionSchema = z.strictObject({
  disposition: z.enum(alertDispositions),
  rationale: z.string().trim().min(20).max(2000),
  version: z.int().min(1),
});

const alertFields = [
  'alerts.id',
  'alerts.customer_id as customerId',
  'customer_user.full_name as customerName',
  'alerts.assignee_id as assigneeId',
  'assignee.full_name as assigneeName',
  'alerts.status',
  'alerts.level',
  'alerts.score',
  'alerts.rule_codes as ruleCodes',
  'alerts.disposition',
  'alerts.rationale',
  'alerts.previous_alert_id as previousAlertId',
  'alerts.created_at as createdAt',
  'alerts.last_activity_at as lastActivityAt',
  'alerts.closed_at as closedAt',
  'alerts.version',
] as const;

/** How serious an alert is, as a number to sort by. */
const severity = sql`case alerts.level when 'CRITICAL' then 4 when 'HIGH' then 3 when 'MEDIUM' then 2 else 1 end`;

function alertQuery(db: Db | DbTransaction) {
  return db
    .selectFrom('alerts')
    .innerJoin('customers', 'customers.id', 'alerts.customer_id')
    .innerJoin('users as customer_user', 'customer_user.id', 'customers.user_id')
    .leftJoin('users as assignee', 'assignee.id', 'alerts.assignee_id');
}

function filterDate(value: string, afterDay = false): Date {
  if (value.length > 10) return new Date(value);
  const midnight = Date.parse(`${value}T00:00:00+05:30`);
  return new Date(midnight + (afterDay ? 86_400_000 : 0));
}

async function lockAlert(trx: DbTransaction, id: string, version: number) {
  const alert = await trx
    .selectFrom('alerts')
    .select(['status', 'level', 'assignee_id', 'version'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!alert) throw new AppError(404, 'NOT_FOUND', 'Alert not found.');
  if (alert.version !== version) {
    throw new AppError(409, 'STALE_VERSION', 'The alert has changed. Reload and review it.');
  }
  return alert;
}

export function alertRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('monitoring.read'));

  router.get('/', async (req, res) => {
    const filters = parse(filterSchema, req.query);
    let base = alertQuery(db);
    const from = filters.from && filterDate(filters.from);
    const to = filters.to && filterDate(filters.to, true);
    const dateOnlyEnd = filters.to?.length === 10;
    if (from && to && (dateOnlyEnd ? from >= to : from > to)) {
      throw new AppError(400, 'VALIDATION', 'The start date must precede the end date.');
    }
    if (filters.status) base = base.where('alerts.status', '=', filters.status);
    if (filters.open) base = base.where('alerts.status', '!=', 'CLOSED');
    if (filters.disposition) base = base.where('alerts.disposition', '=', filters.disposition);
    if (filters.level) base = base.where('alerts.level', '=', filters.level);
    if (filters.rule === 'REPORTED') {
      base = base.where(reportedByCustomer);
    } else if (filters.rule) {
      base = base.where(sql<boolean>`${filters.rule} = any(alerts.rule_codes)`);
    }
    if (filters.assignee === 'UNASSIGNED') {
      base = base.where('alerts.assignee_id', 'is', null);
    } else if (filters.assignee) {
      base = base.where('alerts.assignee_id', '=', filters.assignee);
    }
    if (filters.customer) base = base.where('alerts.customer_id', '=', filters.customer);
    const dateColumn = filters.dateField === 'closed' ? 'alerts.closed_at' : 'alerts.created_at';
    if (from) base = base.where(dateColumn, '>=', from);
    if (to) base = base.where(dateColumn, dateOnlyEnd ? '<' : '<=', to);

    const [items, { total }] = await Promise.all([
      base
        .select(alertFields)
        .select(reportedByCustomer.as('reported'))
        .select(alertScore<number>('percentile').as('unusualPercentile'))
        .$if(filters.sort === 'unusual', (query) =>
          query.orderBy(alertScore('score'), (order) => order.desc().nullsLast()),
        )
        .orderBy(severity, 'desc')
        .orderBy('alerts.score', 'desc')
        .orderBy('alerts.created_at')
        .orderBy('alerts.id')
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    res.json({ items, total });
  });

  router.get('/assignees', async (_req, res) => {
    const items = await db
      .selectFrom('users')
      .select(['id', 'full_name as fullName'])
      .where('role', '=', 'INVESTIGATOR')
      .where('status', '=', 'ACTIVE')
      .orderBy('full_name')
      .orderBy('id')
      .execute();
    res.json({ items });
  });

  /** What an investigator can go on with: the most serious alert that waits for nobody else. */
  router.get('/next', requirePermission('alerts.assign.self'), async (req, res) => {
    const { userId } = authOf(req);
    const alert = await alertQuery(db)
      .leftJoin('case_alerts', 'case_alerts.alert_id', 'alerts.id')
      .leftJoin('cases', 'cases.id', 'case_alerts.case_id')
      .select([...alertFields, 'cases.id as caseId', 'cases.number as caseNumber'])
      .select(reportedByCustomer.as('reported'))
      .where((eb) =>
        eb.or([eb('alerts.assignee_id', '=', userId), eb('alerts.assignee_id', 'is', null)]),
      )
      // What waits for a supervisor is not up to this person.
      .where((eb) =>
        eb.or([
          eb('alerts.status', 'in', ['NEW', 'IN_REVIEW']),
          eb('cases.status', '=', 'INVESTIGATING'),
        ]),
      )
      .orderBy(severity, 'desc')
      // Of two equally serious alerts, the own one comes before the one that nobody has.
      .orderBy('alerts.assignee_id', (order) => order.asc().nullsLast())
      .orderBy('alerts.score', 'desc')
      .orderBy('alerts.created_at')
      .orderBy('alerts.id')
      .limit(1)
      .executeTakeFirst();
    res.json({ alert: alert ?? null });
  });

  router.get('/:id', async (req, res) => {
    const auth = authOf(req);
    const id = uuidParam(req.params.id);
    const detail = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (trx) => {
        const alert = await alertQuery(trx)
          .select(alertFields)
          .select(reportedByCustomer.as('reported'))
          .select(alertScore('detail').as('unusual'))
          .where('alerts.id', '=', id)
          .executeTakeFirst();
        if (!alert) throw new AppError(404, 'NOT_FOUND', 'Alert not found.');
        const evaluations = await trx
          .selectFrom('alert_evidence as alert_evaluations')
          .innerJoin('evaluations', 'evaluations.id', 'alert_evaluations.evaluation_id')
          .innerJoin('transactions', 'transactions.id', 'evaluations.transaction_id')
          .select([
            'evaluations.id',
            'evaluations.transaction_id as transactionId',
            'evaluations.raw_points as rawPoints',
            'evaluations.score',
            'evaluations.context_points as contextPoints',
            'evaluations.level',
            'evaluations.floor',
            'evaluations.risk_context as riskContext',
            'evaluations.engine_version as engineVersion',
            'evaluations.created_at as evaluatedAt',
            'transactions.posted_at as postedAt',
            'transactions.amount_paise as amountPaise',
            'transactions.type as transactionType',
          ])
          .where('alert_evaluations.alert_id', '=', id)
          .orderBy('evaluations.customer_seq', 'desc')
          .execute();
        const results = await trx
          .selectFrom('alert_evidence as alert_evaluations')
          .innerJoin(
            'evaluation_results',
            'evaluation_results.evaluation_id',
            'alert_evaluations.evaluation_id',
          )
          .innerJoin(
            'aml_rule_versions',
            'aml_rule_versions.id',
            'evaluation_results.rule_version_id',
          )
          .innerJoin('aml_rules', 'aml_rules.id', 'aml_rule_versions.rule_id')
          .select([
            'evaluation_results.evaluation_id as evaluationId',
            'evaluation_results.code',
            'evaluation_results.version',
            'evaluation_results.matched',
            'evaluation_results.observed',
            'evaluation_results.threshold',
            'evaluation_results.points',
            'evaluation_results.floor',
            'evaluation_results.policy',
            'evaluation_results.contributing_txn_ids as contributingTransactionIds',
            'aml_rules.name',
            'aml_rules.description',
            'aml_rules.checklist',
          ])
          .where('alert_evaluations.alert_id', '=', id)
          .orderBy('evaluation_results.code')
          .execute();
        const triggerIds = trx
          .selectFrom('alert_evidence as alert_evaluations')
          .innerJoin('evaluations', 'evaluations.id', 'alert_evaluations.evaluation_id')
          .select('evaluations.transaction_id')
          .where('alert_evaluations.alert_id', '=', id);
        const contributorIds = trx
          .selectFrom('alert_evidence as alert_evaluations')
          .innerJoin(
            'evaluation_results',
            'evaluation_results.evaluation_id',
            'alert_evaluations.evaluation_id',
          )
          .select(sql<string>`unnest(evaluation_results.contributing_txn_ids)`.as('transaction_id'))
          .where('alert_evaluations.alert_id', '=', id)
          .where('evaluation_results.matched', '=', true);
        const timeline = await trx
          .selectFrom('transactions')
          .select(['id', 'type', 'amount_paise as amountPaise', 'posted_at as postedAt'])
          .where('id', 'in', triggerIds.union(contributorIds))
          .orderBy('posted_at', 'desc')
          .orderBy('id')
          .limit(101)
          .execute();
        const related = await trx
          .selectFrom('alerts')
          .select(['id', 'status', 'level', 'score', 'created_at as createdAt'])
          .where('customer_id', '=', alert.customerId)
          .where('id', '!=', id)
          .orderBy('created_at', 'desc')
          .limit(10)
          .execute();
        const accounts = await trx
          .selectFrom('accounts')
          .select([
            'id',
            sql<string>`concat('•••• ', right(accounts.number, 4))`.as('number'),
            'type',
            'restriction',
          ])
          .where('customer_id', '=', alert.customerId)
          .where('closed_at', 'is', null)
          .orderBy('accounts.number')
          .execute();
        const latestDisposition = await trx
          .selectFrom('approvals')
          .select(['status', 'reason', 'decision_reason as decisionReason'])
          .where('resource_id', '=', id)
          .where('kind', '=', 'ALERT_DISPOSITION')
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .executeTakeFirst();
        const relatedCase = await trx
          .selectFrom('case_alerts')
          .innerJoin('cases', 'cases.id', 'case_alerts.case_id')
          .select(['cases.id', 'cases.number'])
          .where('case_alerts.alert_id', '=', id)
          .executeTakeFirst();
        const reports = await reportedPayments(trx, { alertIds: [id] });
        const warnings = await trx
          .selectFrom('payment_warnings')
          .select([
            'transaction_id as transactionId',
            'reason',
            'recent_paise as recentPaise',
            'usual_paise as usualPaise',
            'largest_paise as largestPaise',
            'answer',
          ])
          .where('transaction_id', 'in', triggerIds)
          .execute();
        return {
          alert,
          reports,
          evaluations,
          results,
          warnings,
          timeline: timeline.slice(0, 100),
          timelineTruncated: timeline.length > 100,
          related,
          accounts,
          latestDisposition: latestDisposition ?? null,
          relatedCase: relatedCase ?? null,
        };
      });
    await writeAudit(db, {
      actorId: auth.userId,
      action: 'alert.viewed',
      resourceType: 'alert',
      resourceId: id,
      requestId: requestIdOf(req),
    });
    res.json(detail);
  });

  router.post('/:id/assign', async (req, res) => {
    const auth = authOf(req);
    const id = uuidParam(req.params.id);
    const body = parse(assignSchema, req.body);
    const canAssignAny = hasPermission(auth.role, 'alerts.assign.any');
    if (
      !canAssignAny &&
      (!hasPermission(auth.role, 'alerts.assign.self') || body.assigneeId !== auth.userId)
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Investigators can only claim alerts for themselves.');
    }
    const result = await db.transaction().execute(async (trx) => {
      const linked = await trx
        .selectFrom('case_alerts')
        .select('case_id')
        .where('alert_id', '=', id)
        .executeTakeFirst();
      if (linked) {
        if (!canAssignAny) {
          throw new AppError(403, 'FORBIDDEN', 'Only a supervisor can reassign a case.');
        }
        return reassignEscalatedCase(trx, {
          alertId: id,
          caseId: linked.case_id,
          version: body.version,
          assigneeId: body.assigneeId,
          actorId: auth.userId,
          requestId: requestIdOf(req),
        });
      }
      const alert = await lockAlert(trx, id, body.version);
      if (alert.status !== 'NEW' && alert.status !== 'IN_REVIEW') {
        throw new AppError(409, 'ALERT_STATE', 'This alert is unavailable for assignment.');
      }
      if (alert.assignee_id && (!canAssignAny || alert.assignee_id === body.assigneeId)) {
        throw new AppError(409, 'ALREADY_ASSIGNED', 'This alert already has an assignee.');
      }
      const assignee = await trx
        .selectFrom('users')
        .select('id')
        .where('id', '=', body.assigneeId)
        .where('role', '=', 'INVESTIGATOR')
        .where('status', '=', 'ACTIVE')
        .forShare()
        .executeTakeFirst();
      if (!assignee) {
        throw new AppError(400, 'VALIDATION', 'Choose an active investigator.');
      }
      const updated = await trx
        .updateTable('alerts')
        .set((eb) => ({
          assignee_id: body.assigneeId,
          status: 'IN_REVIEW',
          version: eb('version', '+', 1),
        }))
        .where('id', '=', id)
        .returning(['id', 'status', 'assignee_id as assigneeId', 'version'])
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: auth.userId,
        action: 'alert.assigned',
        resourceType: 'alert',
        resourceId: id,
        metadata: { assigneeId: body.assigneeId },
        requestId: requestIdOf(req),
      });
      return updated;
    });
    res.json(result);
  });

  router.post('/:id/disposition', requirePermission('alerts.dispose'), async (req, res) => {
    const auth = authOf(req);
    const id = uuidParam(req.params.id);
    const body = parse(dispositionSchema, req.body);
    const result = await db.transaction().execute(async (trx) => {
      const alert = await lockAlert(trx, id, body.version);
      if (alert.assignee_id !== auth.userId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the assigned investigator can close this alert.',
        );
      }
      if (alert.status !== 'IN_REVIEW') {
        throw new AppError(
          409,
          'ALERT_STATE',
          'The alert must be in review to record a disposition.',
        );
      }
      const pending = alert.level === 'HIGH' || alert.level === 'CRITICAL';
      const updated = await trx
        .updateTable('alerts')
        .set((eb) => ({
          status: pending ? 'PENDING_APPROVAL' : 'CLOSED',
          disposition: pending ? null : body.disposition,
          rationale: pending ? null : body.rationale,
          closed_at: pending ? null : new Date(),
          version: eb('version', '+', 1),
        }))
        .where('id', '=', id)
        .returning(['id', 'status', 'disposition', 'version'])
        .executeTakeFirstOrThrow();
      let approvalId: string | undefined;
      if (pending) {
        const approval = await trx
          .insertInto('approvals')
          .values({
            kind: 'ALERT_DISPOSITION',
            resource_id: id,
            requested_by: auth.userId,
            reason: body.rationale,
            payload: JSON.stringify({
              disposition: body.disposition,
              alertVersion: updated.version,
            }),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        approvalId = approval.id;
      }
      await writeAudit(trx, {
        actorId: auth.userId,
        action: pending ? 'alert.disposition_requested' : 'alert.closed',
        resourceType: 'alert',
        resourceId: id,
        metadata: { disposition: body.disposition, approvalId },
        requestId: requestIdOf(req),
      });
      return { ...updated, approvalId };
    });
    res.status(result.approvalId ? 202 : 200).json(result);
  });

  return router;
}
