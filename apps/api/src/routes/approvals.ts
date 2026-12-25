import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { reportedPayments } from '../monitoring/payment-reports';
import { applyRiskOverride } from '../monitoring/risk';
import { applyCaseClosureDecision, lockCaseClosure } from './cases';
import { decideRefund, lockRefundRequest } from './refunds';
import { lockCustomerAccount, lockRestrictionCase, restrictionStates } from './restrictions';
import { decideRuleActivation, lockRuleActivation } from './rules';

const kinds = [
  'ALERT_DISPOSITION',
  'ACCOUNT_RESTRICTION',
  'CASE_CLOSURE',
  'RULE_ACTIVATION',
  'RISK_OVERRIDE',
  'PAYMENT_REFUND',
] as const;
const statuses = ['PENDING', 'APPROVED', 'RETURNED', 'CANCELLED'] as const;
export const alertDispositions = ['FALSE_POSITIVE', 'INCONCLUSIVE'] as const;

const listSchema = z.strictObject({
  kind: z.enum(kinds).optional(),
  status: z.enum(statuses).optional(),
  order: z.enum(['newest', 'oldest']).default('newest'),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const decisionSchema = z
  .strictObject({
    decision: z.enum(['APPROVE', 'RETURN']),
    reason: z.string().trim().max(2000).optional(),
    version: z.int().min(1),
  })
  .refine(({ decision, reason }) => decision !== 'RETURN' || Boolean(reason), {
    path: ['reason'],
    message: 'Provide a reason for returning the request.',
  });
const restrictionPayload = z.object({
  before: z.enum(restrictionStates),
  target: z.enum(restrictionStates),
  caseId: z.uuid().optional(),
});
const dispositionPayload = z.object({
  disposition: z.enum(alertDispositions),
  alertVersion: z.int().min(1),
});

const notFound = () => new AppError(404, 'NOT_FOUND', 'Approval request not found.');
const stale = () =>
  new AppError(409, 'STALE_VERSION', 'This request changed. Reload and review the latest request.');

export function approvalRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('approvals.decide'));

  router.get('/', async (req, res) => {
    const query = parse(listSchema, req.query);
    let base = db.selectFrom('approvals');
    if (query.kind) base = base.where('approvals.kind', '=', query.kind);
    if (query.status) base = base.where('approvals.status', '=', query.status);
    const [items, { total }] = await Promise.all([
      base
        .innerJoin('users as requester', 'requester.id', 'approvals.requested_by')
        .leftJoin('users as decider', 'decider.id', 'approvals.decided_by')
        .leftJoin('accounts as restricted_account', (join) =>
          join
            .onRef('restricted_account.id', '=', 'approvals.resource_id')
            .on('approvals.kind', '=', 'ACCOUNT_RESTRICTION'),
        )
        .select([
          'approvals.id',
          'approvals.kind',
          'approvals.status',
          'approvals.resource_id as resourceId',
          sql<string | null>`'•••• ' || right(restricted_account.number, 4)`.as('accountNumber'),
          'approvals.payload',
          'approvals.reason',
          'approvals.decision_reason as decisionReason',
          'approvals.requested_by as requestedBy',
          'requester.full_name as requesterName',
          'decider.full_name as deciderName',
          'approvals.created_at as createdAt',
          'approvals.decided_at as decidedAt',
          'approvals.version',
        ])
        .orderBy('approvals.created_at', query.order === 'oldest' ? 'asc' : 'desc')
        .orderBy('approvals.id')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    // A refund moves money, so whoever decides sees the payment and both sides of it.
    const reports = await reportedPayments(db, {
      paymentIds: items
        .filter(({ kind }) => kind === 'PAYMENT_REFUND')
        .map(({ resourceId }) => resourceId),
    });
    res.json({
      items: items.map((item) => ({
        ...item,
        report: reports.find(({ payment }) => payment.id === item.resourceId) ?? null,
      })),
      total,
    });
  });

  router.post('/:id/decision', async (req, res) => {
    const auth = authOf(req);
    const id = uuidParam(req.params.id);
    const body = parse(decisionSchema, req.body);
    const requestId = requestIdOf(req);
    const approves = body.decision === 'APPROVE';
    const result = await db.transaction().execute(async (trx) => {
      // Read request identity first, then lock the affected resource before the approval.
      // Postings and evidence attachment also lock the resource first.
      const seed = await trx
        .selectFrom('approvals')
        .select(['kind', 'resource_id', 'requested_by', 'status', 'version', 'payload'])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!seed) throw notFound();
      if (seed.requested_by === auth.userId) {
        throw new AppError(
          403,
          'SELF_APPROVAL',
          'A different supervisor must decide this request.',
        );
      }
      if (seed.status !== 'PENDING' || seed.version !== body.version) throw stale();

      const lockTarget = async () => {
        if (seed.kind === 'ACCOUNT_RESTRICTION') {
          const account = await lockCustomerAccount(trx, seed.resource_id);
          const { caseId } = restrictionPayload.parse(seed.payload);
          if (caseId) await lockRestrictionCase(trx, caseId, account.customer_id);
          return { kind: seed.kind, account } as const;
        }
        if (seed.kind === 'RULE_ACTIVATION') {
          return {
            kind: seed.kind,
            version: await lockRuleActivation(trx, seed.resource_id),
          } as const;
        }
        if (seed.kind === 'CASE_CLOSURE') {
          return {
            kind: seed.kind,
            caseItem: await lockCaseClosure(trx, seed.resource_id),
          } as const;
        }
        if (seed.kind === 'ALERT_DISPOSITION') {
          const alert = await trx
            .selectFrom('alerts')
            .select(['status', 'version'])
            .where('id', '=', seed.resource_id)
            .forUpdate()
            .executeTakeFirst();
          return { kind: seed.kind, alert } as const;
        }
        if (seed.kind === 'PAYMENT_REFUND') {
          return {
            kind: seed.kind,
            refund: await lockRefundRequest(trx, seed.resource_id, seed.payload),
          } as const;
        }
        const customer = await trx
          .selectFrom('customers')
          .select('id')
          .where('id', '=', seed.resource_id)
          .forNoKeyUpdate()
          .executeTakeFirst();
        if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
        return { kind: seed.kind, customerId: customer.id } as const;
      };
      const target = await lockTarget();
      const request = await trx
        .selectFrom('approvals')
        .select(['reason', 'payload', 'status', 'version'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!request || request.status !== 'PENDING' || request.version !== body.version)
        throw stale();

      const now = new Date();
      if (target.kind === 'ACCOUNT_RESTRICTION') {
        const payload = restrictionPayload.parse(request.payload);
        if (target.account.closed_at || target.account.restriction !== payload.before)
          throw stale();
        if (approves) {
          await trx
            .updateTable('accounts')
            .set({ restriction: payload.target })
            .where('id', '=', seed.resource_id)
            .execute();
          await writeAudit(trx, {
            actorId: auth.userId,
            action: 'account.restriction_changed',
            resourceType: 'account',
            resourceId: seed.resource_id,
            metadata: { approvalId: id, before: payload.before, target: payload.target },
            requestId,
          });
        }
        if (payload.caseId) {
          await trx
            .insertInto('case_events')
            .values({
              case_id: payload.caseId,
              actor_id: auth.userId,
              kind: approves ? 'RESTRICTION_APPROVED' : 'RESTRICTION_RETURNED',
              body: approves
                ? `Account restriction changed to ${payload.target}. Approval ${id}.`
                : `Account restriction request returned. Approval ${id}.`,
            })
            .execute();
        }
      } else if (target.kind === 'RULE_ACTIVATION') {
        await decideRuleActivation(trx, target.version, {
          approves,
          deciderId: auth.userId,
          requestId,
          approvalId: id,
        });
      } else if (target.kind === 'CASE_CLOSURE') {
        await applyCaseClosureDecision(trx, target.caseItem, request, {
          decision: body.decision,
          reason: body.reason,
          deciderId: auth.userId,
          requestId,
        });
      } else if (target.kind === 'RISK_OVERRIDE') {
        if (approves) {
          await applyRiskOverride(trx, {
            customerId: target.customerId,
            payload: request.payload,
            reason: request.reason,
            actorId: auth.userId,
            requestId,
          });
        }
      } else if (target.kind === 'PAYMENT_REFUND') {
        await decideRefund(trx, target.refund, request.payload, {
          approves,
          approvalId: id,
          requestedBy: seed.requested_by,
          deciderId: auth.userId,
          requestId,
        });
      } else {
        const payload = dispositionPayload.parse(request.payload);
        if (
          !target.alert ||
          target.alert.status !== 'PENDING_APPROVAL' ||
          target.alert.version !== payload.alertVersion
        ) {
          throw stale();
        }
        await trx
          .updateTable('alerts')
          .set((eb) => ({
            status: approves ? 'CLOSED' : 'IN_REVIEW',
            disposition: approves ? payload.disposition : null,
            rationale: approves ? request.reason : null,
            closed_at: approves ? now : null,
            version: eb('version', '+', 1),
          }))
          .where('id', '=', seed.resource_id)
          .execute();
      }

      const decision = await trx
        .updateTable('approvals')
        .set((eb) => ({
          status: approves ? 'APPROVED' : 'RETURNED',
          decided_by: auth.userId,
          decided_at: now,
          decision_reason: body.reason || null,
          version: eb('version', '+', 1),
        }))
        .where('id', '=', id)
        .returning(['id', 'status', 'version', 'decided_at as decidedAt'])
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: auth.userId,
        action: approves ? 'approval.approved' : 'approval.returned',
        resourceType: 'approval',
        resourceId: id,
        metadata: { kind: seed.kind, resourceId: seed.resource_id },
        requestId,
      });
      return decision;
    });
    res.json(result);
  });

  return router;
}
