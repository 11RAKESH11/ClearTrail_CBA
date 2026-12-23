import { createHash } from 'node:crypto';
import {
  formatPaise,
  hasPermission,
  PAYMENT_REPORTED,
  PAYMENT_REPORT_STATEMENTS,
} from '@cleartrail/core';
import { Router } from 'express';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { ApprovalsTable, Db, DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { ringEvidence } from '../ml/saved-rings';
import { buildAccountNetwork, resolveNetworkFilters } from '../monitoring/network';
import { reportedByCustomer, reportedPayments } from '../monitoring/payment-reports';
import { customerRisk, lockCustomerRisk } from '../monitoring/risk';

const statuses = ['INVESTIGATING', 'PENDING_APPROVAL', 'CLOSED'] as const;
const outcomes = ['SUSPICIOUS_SIMULATED', 'NOT_SUSPICIOUS', 'INCONCLUSIVE'] as const;
const disposition = {
  SUSPICIOUS_SIMULATED: 'CONFIRMED_SIMULATED',
  NOT_SUSPICIOUS: 'FALSE_POSITIVE',
  INCONCLUSIVE: 'INCONCLUSIVE',
} as const;

const listSchema = z.strictObject({
  status: z.enum(statuses).optional(),
  open: z.literal('true').optional(),
  customerId: z.uuid().optional(),
  ownerId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const createSchema = z.strictObject({
  alertIds: z
    .array(z.uuid())
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Choose each alert only once.',
    }),
  summary: z.string().trim().min(20).max(2000),
});
const addAlertSchema = z.strictObject({ alertId: z.uuid(), version: z.int().min(1) });
const noteSchema = z.strictObject({ body: z.string().trim().min(1).max(4000) });
const networkDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const evidenceSchema = z.discriminatedUnion('sourceType', [
  z.strictObject({
    sourceType: z.enum(['TRANSACTION', 'EVALUATION', 'RING']),
    sourceId: z.uuid(),
  }),
  z.strictObject({
    sourceType: z.literal('NETWORK'),
    sourceId: z.uuid(),
    from: networkDate.optional(),
    to: networkDate.optional(),
    depth: z.int().min(1).max(3).default(2),
  }),
]);
const proposeClosureSchema = z.strictObject({
  outcome: z.enum(outcomes),
  rationale: z.string().trim().min(20).max(2000),
  version: z.int().min(1),
});
const closurePayload = z.object({
  outcome: z.enum(outcomes),
  caseVersion: z.int().min(1),
  alertVersions: z.array(z.object({ id: z.uuid(), version: z.int().min(1) })),
});

const caseFields = [
  'cases.id',
  'cases.number',
  'cases.customer_id as customerId',
  'customer_user.full_name as customerName',
  'cases.status',
  'cases.owner_id as ownerId',
  'owner.full_name as ownerName',
  'cases.summary',
  'cases.outcome',
  'cases.created_at as createdAt',
  'cases.updated_at as updatedAt',
  'cases.closed_at as closedAt',
  'cases.version',
] as const;

const evidenceFields = [
  'id',
  'source_type as sourceType',
  'source_id as sourceId',
  'snapshot',
  'sha256',
  'created_by as createdBy',
  'created_at as createdAt',
] as const;

const missing = () => new AppError(404, 'NOT_FOUND', 'Case not found.');
const stale = () =>
  new AppError(
    409,
    'STALE_VERSION',
    'This case or its alerts changed. Reload and review the latest evidence.',
  );
const notInvestigating = () =>
  new AppError(409, 'CASE_STATE', 'The case must be investigating for this action.');

function caseQuery(db: Executor) {
  return db
    .selectFrom('cases')
    .innerJoin('customers', 'customers.id', 'cases.customer_id')
    .innerJoin('users as customer_user', 'customer_user.id', 'customers.user_id')
    .innerJoin('users as owner', 'owner.id', 'cases.owner_id');
}

function caseAlerts(db: Executor, caseId: string) {
  return db
    .selectFrom('case_alerts')
    .innerJoin('alerts', 'alerts.id', 'case_alerts.alert_id')
    .where('case_alerts.case_id', '=', caseId);
}

async function readCase(db: Executor, id: string) {
  const item = await caseQuery(db).select(caseFields).where('cases.id', '=', id).executeTakeFirst();
  if (!item) throw missing();
  const [alerts, timeline, evidence, relatedEvidence, accounts] = await Promise.all([
    caseAlerts(db, id)
      .select([
        'alerts.id',
        'alerts.status',
        'alerts.level',
        'alerts.score',
        'alerts.rule_codes as ruleCodes',
        'alerts.disposition',
      ])
      .select(reportedByCustomer.as('reported'))
      .orderBy('alerts.created_at')
      .orderBy('alerts.id')
      .execute(),
    db
      .selectFrom('case_events')
      .leftJoin('users', 'users.id', 'case_events.actor_id')
      .select([
        'case_events.id',
        'case_events.kind',
        'case_events.body',
        'users.full_name as actorName',
        'case_events.created_at as createdAt',
      ])
      .where('case_events.case_id', '=', id)
      .orderBy('case_events.created_at')
      .orderBy('case_events.id')
      .execute(),
    db
      .selectFrom('evidence_items')
      .select(evidenceFields)
      .where('case_id', '=', id)
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
    caseAlerts(db, id)
      .innerJoin('alert_evidence as alert_evaluations', 'alert_evaluations.alert_id', 'alerts.id')
      .innerJoin('evaluations', 'evaluations.id', 'alert_evaluations.evaluation_id')
      .innerJoin('transactions', 'transactions.id', 'evaluations.transaction_id')
      .select([
        'evaluations.id as evaluationId',
        'evaluations.score',
        'transactions.id as transactionId',
        'transactions.type',
        'transactions.amount_paise as amountPaise',
        'transactions.posted_at as postedAt',
      ])
      .orderBy('evaluations.customer_seq', 'desc')
      .orderBy('evaluations.id', 'desc')
      .limit(100)
      .execute(),
    db
      .selectFrom('accounts')
      .select([
        'id',
        'type',
        sql<string>`concat('•••• ', right(number, 4))`.as('number'),
        'restriction',
        'closed_at as closedAt',
      ])
      .where('customer_id', '=', item.customerId)
      .orderBy('number')
      .execute(),
  ]);
  const reports = await reportedPayments(db, { alertIds: alerts.map((alert) => alert.id) });
  return { case: item, alerts, reports, timeline, evidence, relatedEvidence, accounts };
}

async function lockedCase(trx: DbTransaction, id: string) {
  const item = await trx
    .selectFrom('cases')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!item) throw missing();
  return item;
}

function requireOwner(item: { owner_id: string }, actorId: string) {
  if (item.owner_id !== actorId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the lead investigator can take this action.');
  }
}

function requireOpen(item: { status: string }) {
  if (item.status === 'CLOSED') throw new AppError(422, 'CASE_CLOSED', 'The case is closed.');
}

async function groupableAlerts(
  trx: DbTransaction,
  ids: string[],
  expected?: { ownerId: string; customerId?: string },
) {
  const rows = await trx
    .selectFrom('alerts')
    .select(['id', 'customer_id', 'status', 'assignee_id'])
    .where('id', 'in', ids)
    .orderBy('id')
    .forUpdate()
    .execute();
  if (rows.length !== ids.length)
    throw new AppError(404, 'NOT_FOUND', 'One or more alerts were not found.');
  const customerId = expected?.customerId ?? rows[0]!.customer_id;
  if (rows.some((row) => row.customer_id !== customerId)) {
    throw new AppError(422, 'MIXED_CUSTOMERS', 'All alerts must belong to the same customer.');
  }
  if (rows.some((row) => row.status === 'ESCALATED')) {
    throw new AppError(409, 'ALREADY_GROUPED', 'An alert already belongs to a case.');
  }
  if (expected && rows.some((row) => row.assignee_id !== expected.ownerId)) {
    throw new AppError(403, 'FORBIDDEN', 'Only alerts assigned to you can be escalated.');
  }
  if (rows.some((row) => row.status !== 'IN_REVIEW')) {
    throw new AppError(409, 'ALERT_STATE', 'Each alert must be in review.');
  }
  const ownerId = expected?.ownerId ?? rows[0]!.assignee_id;
  if (!ownerId || rows.some((row) => row.assignee_id !== ownerId)) {
    throw new AppError(422, 'MIXED_ASSIGNEES', 'Choose alerts assigned to the same investigator.');
  }
  return { customerId, ownerId };
}

async function attachAlerts(trx: DbTransaction, caseId: string, ids: string[]) {
  await trx
    .insertInto('case_alerts')
    .values(ids.map((alertId) => ({ case_id: caseId, alert_id: alertId })))
    .execute();
  await trx
    .updateTable('alerts')
    .set((eb) => ({ status: 'ESCALATED', version: eb('version', '+', 1) }))
    .where('id', 'in', ids)
    .execute();
}

function appendEvent(
  trx: DbTransaction,
  caseId: string,
  actorId: string,
  kind: string,
  body: string,
) {
  return trx
    .insertInto('case_events')
    .values({ case_id: caseId, actor_id: actorId, kind, body })
    .returning(['id', 'kind', 'body', 'created_at as createdAt'])
    .executeTakeFirstOrThrow();
}

export async function lockCaseClosure(trx: DbTransaction, caseId: string) {
  const customer = await trx
    .selectFrom('cases')
    .select('customer_id')
    .where('id', '=', caseId)
    .executeTakeFirst();
  if (!customer) throw missing();
  // Restriction decisions and risk history updates use customer-before-subject locks.
  await trx
    .selectFrom('customers')
    .select('id')
    .where('id', '=', customer.customer_id)
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  await lockCustomerRisk(trx, customer.customer_id);
  const item = await lockedCase(trx, caseId);
  const alerts = await lockCaseAlerts(trx, caseId);
  return { item, alerts };
}

function lockCaseAlerts(trx: DbTransaction, caseId: string) {
  return caseAlerts(trx, caseId)
    .select(['alerts.id', 'alerts.status', 'alerts.version'])
    .orderBy('alerts.id')
    .forUpdate('alerts')
    .execute();
}

export async function reassignEscalatedCase(
  trx: DbTransaction,
  input: {
    alertId: string;
    caseId: string;
    version: number;
    assigneeId: string;
    actorId: string;
    requestId: string;
  },
) {
  const item = await lockedCase(trx, input.caseId);
  const alerts = await lockCaseAlerts(trx, item.id);
  const alert = alerts.find(({ id }) => id === input.alertId);
  if (!alert || alert.version !== input.version) throw stale();
  if (item.status !== 'INVESTIGATING' || alert.status !== 'ESCALATED') throw notInvestigating();
  if (item.owner_id === input.assigneeId) {
    throw new AppError(409, 'ALREADY_ASSIGNED', 'This investigator is already leading the case.');
  }
  const investigator = await trx
    .selectFrom('users')
    .select('full_name')
    .where('id', '=', input.assigneeId)
    .where('role', '=', 'INVESTIGATOR')
    .where('status', '=', 'ACTIVE')
    .forShare()
    .executeTakeFirst();
  if (!investigator) throw new AppError(400, 'VALIDATION', 'Choose an active investigator.');

  await trx
    .updateTable('cases')
    .set((eb) => ({
      owner_id: input.assigneeId,
      updated_at: new Date(),
      version: eb('version', '+', 1),
    }))
    .where('id', '=', item.id)
    .execute();
  await trx
    .updateTable('alerts')
    .set((eb) => ({ assignee_id: input.assigneeId, version: eb('version', '+', 1) }))
    .where(
      'id',
      'in',
      alerts.map(({ id }) => id),
    )
    .execute();
  await appendEvent(
    trx,
    item.id,
    input.actorId,
    'CASE_REASSIGNED',
    `${investigator.full_name} now leads the case.`,
  );
  await writeAudit(trx, {
    actorId: input.actorId,
    action: 'case.reassigned',
    resourceType: 'case',
    resourceId: item.id,
    metadata: { from: item.owner_id, to: input.assigneeId },
    requestId: input.requestId,
  });
  return {
    id: alert.id,
    status: alert.status,
    assigneeId: input.assigneeId,
    version: alert.version + 1,
  };
}

export async function applyCaseClosureDecision(
  trx: DbTransaction,
  { item, alerts }: Awaited<ReturnType<typeof lockCaseClosure>>,
  request: Pick<Selectable<ApprovalsTable>, 'payload' | 'reason'>,
  {
    decision,
    reason,
    deciderId,
    requestId,
  }: {
    decision: 'APPROVE' | 'RETURN';
    reason: string | undefined;
    deciderId: string;
    requestId: string;
  },
) {
  const payload = closurePayload.parse(request.payload);
  if (item.status !== 'PENDING_APPROVAL' || item.version !== payload.caseVersion) throw stale();
  const expectedVersions = new Map(payload.alertVersions.map((alert) => [alert.id, alert.version]));
  const approved = decision === 'APPROVE';
  if (
    approved &&
    (expectedVersions.size !== alerts.length ||
      alerts.some(
        (alert) => alert.status !== 'ESCALATED' || expectedVersions.get(alert.id) !== alert.version,
      ))
  ) {
    throw stale();
  }

  const now = new Date();
  await trx
    .updateTable('cases')
    .set((eb) => ({
      status: approved ? 'CLOSED' : 'INVESTIGATING',
      outcome: approved ? payload.outcome : null,
      closed_at: approved ? now : null,
      updated_at: now,
      version: eb('version', '+', 1),
    }))
    .where('id', '=', item.id)
    .execute();
  if (approved) {
    await trx
      .updateTable('alerts')
      .set((eb) => ({
        status: 'CLOSED',
        disposition: disposition[payload.outcome],
        rationale: request.reason,
        closed_at: now,
        version: eb('version', '+', 1),
      }))
      .where(
        'id',
        'in',
        alerts.map((alert) => alert.id),
      )
      .execute();
    if (payload.outcome === 'SUSPICIOUS_SIMULATED') await customerRisk(trx, item.customer_id, now);
  }
  await appendEvent(
    trx,
    item.id,
    deciderId,
    approved ? 'CASE_CLOSED' : 'CLOSURE_RETURNED',
    approved
      ? `Outcome ${payload.outcome}. ${reason ?? request.reason}`
      : (reason ?? 'Closure returned for review.'),
  );
  await writeAudit(trx, {
    actorId: deciderId,
    action: approved ? 'case.closed' : 'case.closure_returned',
    resourceType: 'case',
    resourceId: item.id,
    metadata: { outcome: approved ? payload.outcome : undefined },
    requestId,
  });
}

async function evidenceSnapshot(
  trx: DbTransaction,
  source: z.infer<typeof evidenceSchema>,
  customerId: string,
) {
  if (source.sourceType === 'NETWORK') {
    const account = await trx
      .selectFrom('accounts')
      .select('id')
      .where('id', '=', source.sourceId)
      .where('customer_id', '=', customerId)
      .executeTakeFirst();
    if (!account) throw new AppError(404, 'NOT_FOUND', 'Network account not found.');
    const filters = resolveNetworkFilters(source);
    const graph = await buildAccountNetwork(trx, source.sourceId, filters);
    return { ...filters, ...graph };
  }
  if (source.sourceType === 'RING') return ringEvidence(trx, source.sourceId, customerId);
  if (source.sourceType === 'TRANSACTION') {
    const posted = await trx
      .selectFrom('transactions')
      .innerJoin('accounts as debit', 'debit.id', 'transactions.source_account_id')
      .innerJoin('accounts as credit', 'credit.id', 'transactions.target_account_id')
      .select([
        'transactions.id',
        'transactions.type',
        'transactions.channel',
        'transactions.amount_paise as amountPaise',
        'transactions.posted_at as postedAt',
        'transactions.source_account_id as sourceAccountId',
        'transactions.target_account_id as targetAccountId',
        'transactions.purpose_code as purposeCode',
      ])
      .where('transactions.id', '=', source.sourceId)
      .where((eb) =>
        eb.or([
          eb('debit.customer_id', '=', customerId),
          eb('credit.customer_id', '=', customerId),
        ]),
      )
      .executeTakeFirst();
    if (!posted) throw new AppError(404, 'NOT_FOUND', 'Transaction evidence not found.');
    return posted;
  }
  const evaluation = await trx
    .selectFrom('evaluations')
    .select([
      'id',
      'transaction_id as transactionId',
      'rule_set as ruleSet',
      'risk_context as riskContext',
      'raw_points as rawPoints',
      'score',
      'level',
      'engine_version as engineVersion',
    ])
    .where('id', '=', source.sourceId)
    .where('customer_id', '=', customerId)
    .executeTakeFirst();
  if (!evaluation) throw new AppError(404, 'NOT_FOUND', 'Evaluation evidence not found.');
  const results = await trx
    .selectFrom('evaluation_results')
    .select([
      'code',
      'version',
      'matched',
      'observed',
      'threshold',
      'points',
      'contributing_txn_ids as contributingTransactionIds',
    ])
    .where('evaluation_id', '=', evaluation.id)
    .orderBy('code')
    .execute();
  return { ...evaluation, results };
}

function orderedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedJson);
  if (value instanceof Date) return value.toISOString();
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, orderedJson(entry)]),
    );
  }
  return value;
}

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => htmlEntities[character]!);
}

const reportTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

type CaseDetail = Awaited<ReturnType<typeof readCase>>;

/** Whether a reported payment went back to the customer, as one line of the printed report. */
function refundLine({ refund }: CaseDetail['reports'][number]['payment']) {
  if (refund?.status === 'APPROVED' && refund.decidedAt) {
    return `<br>Refunded ${escapeHtml(formatPaise(refund.amountPaise))} · ${escapeHtml(reportTime.format(refund.decidedAt))} IST`;
  }
  return refund?.status === 'PENDING'
    ? `<br>Refund of ${escapeHtml(formatPaise(refund.amountPaise))} waits for approval`
    : '';
}

function caseReport(detail: CaseDetail) {
  const item = detail.case;
  const alerts = detail.alerts
    .map(
      (alert) =>
        `<li>${escapeHtml(alert.id)} · ${escapeHtml(alert.level)} · score ${alert.score} · ${escapeHtml(alert.disposition ?? alert.status)} · ${escapeHtml([...(alert.reported ? [PAYMENT_REPORTED] : []), ...alert.ruleCodes].join(', '))}</li>`,
    )
    .join('');
  const reports = detail.reports
    .map(
      ({ sender, reason, note, reportedAt, payment }) =>
        `<li><strong>${escapeHtml(sender.name)}</strong> · ${escapeHtml(reportTime.format(reportedAt))} IST · “${escapeHtml(PAYMENT_REPORT_STATEMENTS[reason])}”<br>${escapeHtml(formatPaise(payment.amountPaise))} · ${escapeHtml(reportTime.format(payment.postedAt))} IST · ${escapeHtml(payment.id)}${refundLine(payment)}${note ? `<p>${escapeHtml(note)}</p>` : ''}</li>`,
    )
    .join('');
  const timeline = detail.timeline
    .map(
      (entry) =>
        `<li><strong>${escapeHtml(entry.kind.replaceAll('_', ' '))}</strong> · ${escapeHtml(reportTime.format(entry.createdAt))} IST · ${escapeHtml(entry.actorName ?? 'System')}<p>${escapeHtml(entry.body)}</p></li>`,
    )
    .join('');
  const transactions = detail.relatedEvidence
    .map(
      (entry) =>
        `<li>${escapeHtml(entry.type)} · ${escapeHtml(formatPaise(entry.amountPaise))} · ${escapeHtml(reportTime.format(entry.postedAt))} IST · ${escapeHtml(entry.transactionId)}</li>`,
    )
    .join('');
  const evidence = detail.evidence
    .map(
      (entry) =>
        `<li>${escapeHtml(entry.sourceType)} · ${escapeHtml(entry.sourceId)}<br>SHA-256 <code>${escapeHtml(entry.sha256)}</code></li>`,
    )
    .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Simulation case report ${escapeHtml(item.number)}</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;max-width:55rem;margin:2.5rem auto;padding:0 1.5rem;color:#172e42}
h1,h2{line-height:1.2}li{margin:.45rem 0;overflow-wrap:anywhere}p{white-space:pre-wrap;overflow-wrap:anywhere}
footer{border-top:1px solid #8998a5;margin-top:2.5rem;padding-top:.5rem;font-weight:700}
@page{margin:18mm 15mm 24mm}
@media print{body{margin:0;padding:0}footer{position:fixed;bottom:-14mm;left:0;right:0;margin:0}li{break-inside:avoid}}
</style></head>
<body><main><h1>Simulation case report ${escapeHtml(item.number)}</h1>
<p>Customer ${escapeHtml(item.customerName)}\nLead investigator ${escapeHtml(item.ownerName)}\nStatus ${escapeHtml(item.status)}\nOutcome ${escapeHtml(item.outcome ?? 'Pending')}</p>
<h2>Summary</h2><p>${escapeHtml(item.summary)}</p>
<h2>Linked alerts</h2><ul>${alerts}</ul>
${reports ? `<h2>Payments reported by customers</h2><ul>${reports}</ul>` : ''}
<h2>Transaction facts</h2>${transactions ? `<ul>${transactions}</ul>` : '<p>No related transactions recorded.</p>'}
<h2>Timeline and decisions</h2><ol>${timeline}</ol>
<h2>Evidence hashes</h2>${evidence ? `<ul>${evidence}</ul>` : '<p>No evidence pinned.</p>'}
</main><footer>Simulation · For training use only · Ineligible for regulatory filing</footer></body></html>`;
}

export function caseRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('monitoring.read'));

  router.get('/', async (req, res) => {
    const filters = parse(listSchema, req.query);
    let base = caseQuery(db);
    if (filters.status) base = base.where('cases.status', '=', filters.status);
    if (filters.open) base = base.where('cases.status', '!=', 'CLOSED');
    if (filters.customerId) base = base.where('cases.customer_id', '=', filters.customerId);
    if (filters.ownerId) base = base.where('cases.owner_id', '=', filters.ownerId);
    const [items, { total }] = await Promise.all([
      base
        .select(caseFields)
        .orderBy('cases.updated_at', 'desc')
        .orderBy('cases.id')
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    res.json({ items, total });
  });

  router.post('/', async (req, res) => {
    const { userId: actorId, role } = authOf(req);
    const supervisor = hasPermission(role, 'alerts.assign.any');
    if (!supervisor && !hasPermission(role, 'alerts.dispose')) {
      throw new AppError(403, 'FORBIDDEN', 'Only investigators and supervisors can open cases.');
    }
    const { alertIds, summary } = parse(createSchema, req.body);
    const item = await db.transaction().execute(async (trx) => {
      const { customerId, ownerId } = await groupableAlerts(
        trx,
        alertIds,
        supervisor ? undefined : { ownerId: actorId },
      );
      if (supervisor) {
        const lead = await trx
          .selectFrom('users')
          .select('id')
          .where('id', '=', ownerId)
          .where('role', '=', 'INVESTIGATOR')
          .where('status', '=', 'ACTIVE')
          .forShare()
          .executeTakeFirst();
        if (!lead)
          throw new AppError(
            409,
            'INACTIVE_ASSIGNEE',
            'Reassign these alerts to an active investigator first.',
          );
      }
      const created = await trx
        .insertInto('cases')
        .values({ customer_id: customerId, owner_id: ownerId, summary })
        .returning(['id', 'number', 'status', 'version'])
        .executeTakeFirstOrThrow();
      await attachAlerts(trx, created.id, alertIds);
      await appendEvent(
        trx,
        created.id,
        actorId,
        'CASE_CREATED',
        `Escalated ${alertIds.length} alerts.`,
      );
      await writeAudit(trx, {
        actorId,
        action: 'case.created',
        resourceType: 'case',
        resourceId: created.id,
        metadata: { alertCount: alertIds.length, ownerId },
        requestId: requestIdOf(req),
      });
      return created;
    });
    res.status(201).json(item);
  });

  router.get('/:id', async (req, res) => {
    const id = uuidParam(req.params.id);
    const detail = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute((trx) => readCase(trx, id));
    await writeAudit(db, {
      actorId: authOf(req).userId,
      action: 'case.viewed',
      resourceType: 'case',
      resourceId: id,
      requestId: requestIdOf(req),
    });
    res.json(detail);
  });

  router.post('/:id/alerts', requirePermission('alerts.dispose'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const actorId = authOf(req).userId;
    const { alertId, version } = parse(addAlertSchema, req.body);
    const updated = await db.transaction().execute(async (trx) => {
      const item = await lockedCase(trx, id);
      requireOwner(item, actorId);
      if (item.version !== version) throw stale();
      if (item.status !== 'INVESTIGATING') throw notInvestigating();
      await groupableAlerts(trx, [alertId], { ownerId: actorId, customerId: item.customer_id });
      await attachAlerts(trx, id, [alertId]);
      const updated = await trx
        .updateTable('cases')
        .set((eb) => ({ version: eb('version', '+', 1), updated_at: new Date() }))
        .where('id', '=', id)
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      await appendEvent(trx, id, actorId, 'ALERT_ADDED', `Escalated alert ${alertId}.`);
      await writeAudit(trx, {
        actorId,
        action: 'case.alert_added',
        resourceType: 'case',
        resourceId: id,
        metadata: { alertId },
        requestId: requestIdOf(req),
      });
      return updated;
    });
    res.json(updated);
  });

  router.post('/:id/notes', async (req, res) => {
    const id = uuidParam(req.params.id);
    const actorId = authOf(req).userId;
    const { body } = parse(noteSchema, req.body);
    const note = await db.transaction().execute(async (trx) => {
      const item = await lockedCase(trx, id);
      requireOpen(item);
      const note = await appendEvent(trx, id, actorId, 'NOTE', body);
      await trx.updateTable('cases').set({ updated_at: new Date() }).where('id', '=', id).execute();
      await writeAudit(trx, {
        actorId,
        action: 'case.note_added',
        resourceType: 'case',
        resourceId: id,
        metadata: { noteId: note.id },
        requestId: requestIdOf(req),
      });
      return note;
    });
    res.status(201).json(note);
  });

  router.post('/:id/evidence', requirePermission('alerts.dispose'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const actorId = authOf(req).userId;
    const body = parse(evidenceSchema, req.body);
    const evidence = await db.transaction().execute(async (trx) => {
      const item = await lockedCase(trx, id);
      requireOwner(item, actorId);
      requireOpen(item);
      const snapshot = JSON.stringify(
        orderedJson(await evidenceSnapshot(trx, body, item.customer_id)),
      );
      const sha256 = createHash('sha256').update(snapshot).digest('hex');
      const created = await trx
        .insertInto('evidence_items')
        .values({
          case_id: id,
          source_id: body.sourceId,
          source_type: body.sourceType,
          snapshot,
          sha256,
          created_by: actorId,
        })
        .returning(evidenceFields)
        .executeTakeFirstOrThrow();
      await appendEvent(
        trx,
        id,
        actorId,
        'EVIDENCE_PINNED',
        `Pinned ${body.sourceType.toLowerCase()} ${body.sourceId}.`,
      );
      const pending = item.status === 'PENDING_APPROVAL';
      const now = new Date();
      if (pending) {
        await trx
          .updateTable('approvals')
          .set((eb) => ({
            status: 'CANCELLED',
            decision_reason: 'New evidence was pinned.',
            decided_at: now,
            version: eb('version', '+', 1),
          }))
          .where('resource_id', '=', id)
          .where('kind', '=', 'CASE_CLOSURE')
          .where('status', '=', 'PENDING')
          .execute();
        await appendEvent(trx, id, actorId, 'CLOSURE_CANCELLED', 'New evidence was pinned.');
      }
      await trx
        .updateTable('cases')
        .set((eb) => ({
          updated_at: now,
          status: 'INVESTIGATING',
          version: eb('version', '+', 1),
        }))
        .where('id', '=', id)
        .execute();
      await writeAudit(trx, {
        actorId,
        action: 'case.evidence_pinned',
        resourceType: 'case',
        resourceId: id,
        metadata: { evidenceId: created.id, sha256, cancelledClosure: pending },
        requestId: requestIdOf(req),
      });
      return created;
    });
    res.status(201).json(evidence);
  });

  router.post('/:id/closure', requirePermission('alerts.dispose'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const actorId = authOf(req).userId;
    const { outcome, rationale, version } = parse(proposeClosureSchema, req.body);
    const result = await db.transaction().execute(async (trx) => {
      const { item, alerts } = await lockCaseClosure(trx, id);
      requireOwner(item, actorId);
      if (item.version !== version) throw stale();
      if (
        item.status !== 'INVESTIGATING' ||
        !alerts.length ||
        alerts.some((alert) => alert.status !== 'ESCALATED')
      )
        throw notInvestigating();
      const updated = await trx
        .updateTable('cases')
        .set((eb) => ({
          status: 'PENDING_APPROVAL',
          updated_at: new Date(),
          version: eb('version', '+', 1),
        }))
        .where('id', '=', id)
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      const approval = await trx
        .insertInto('approvals')
        .values({
          kind: 'CASE_CLOSURE',
          resource_id: id,
          requested_by: actorId,
          reason: rationale,
          payload: JSON.stringify({
            outcome,
            caseVersion: updated.version,
            alertVersions: alerts.map((alert) => ({ id: alert.id, version: alert.version })),
          }),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await appendEvent(
        trx,
        id,
        actorId,
        'CLOSURE_REQUESTED',
        `Proposed outcome ${outcome}. ${rationale}`,
      );
      await writeAudit(trx, {
        actorId,
        action: 'case.closure_requested',
        resourceType: 'case',
        resourceId: id,
        metadata: { approvalId: approval.id, outcome },
        requestId: requestIdOf(req),
      });
      return { ...updated, approvalId: approval.id };
    });
    res.status(202).json(result);
  });

  router.get('/:id/report', async (req, res) => {
    const id = uuidParam(req.params.id);
    const detail = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute((trx) => readCase(trx, id));
    await writeAudit(db, {
      actorId: authOf(req).userId,
      action: 'case.report_exported',
      resourceType: 'case',
      resourceId: id,
      requestId: requestIdOf(req),
    });
    res.attachment(`${detail.case.number}-simulation.html`).type('html').send(caseReport(detail));
  });
  return router;
}
