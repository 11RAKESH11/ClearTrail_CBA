import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, DbTransaction } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

export const restrictionStates = ['NONE', 'DEBIT', 'FULL'] as const;

const requestSchema = z
  .strictObject({
    target: z.enum(restrictionStates),
    reason: z.string().trim().min(20).max(1000),
    alertId: z.uuid().optional(),
    caseId: z.uuid().optional(),
  })
  .refine(({ alertId, caseId }) => !(alertId && caseId), {
    message: 'Choose either an alert or a case.',
  });

/** Use the same customer-before-account lock order as the posting service. */
export async function lockCustomerAccount(trx: DbTransaction, id: string) {
  const account = await trx
    .selectFrom('accounts')
    .select('customer_id')
    .where('id', '=', id)
    .executeTakeFirst();
  if (!account?.customer_id) throw new AppError(404, 'NOT_FOUND', 'Customer account not found.');
  await trx
    .selectFrom('customers')
    .select('id')
    .where('id', '=', account.customer_id)
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  const locked = await trx
    .selectFrom('accounts')
    .select(['id', 'restriction', 'closed_at', 'customer_id'])
    .where('id', '=', id)
    .where('customer_id', '=', account.customer_id)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (!locked) throw new AppError(404, 'NOT_FOUND', 'Customer account not found.');
  return { ...locked, customer_id: account.customer_id };
}

export async function lockRestrictionCase(trx: DbTransaction, caseId: string, customerId: string) {
  const linked = await trx
    .selectFrom('cases')
    .select(['id', 'status'])
    .where('id', '=', caseId)
    .where('customer_id', '=', customerId)
    .forUpdate()
    .executeTakeFirst();
  if (!linked) throw new AppError(404, 'NOT_FOUND', 'Related case not found.');
  return linked;
}

export function restrictionRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  router.post(
    '/:id/restriction-requests',
    authenticate(db, tokens),
    requirePermission('restrictions.request'),
    async (req, res) => {
      const auth = authOf(req);
      const id = uuidParam(req.params.id);
      const body = parse(requestSchema, req.body);
      const approval = await db.transaction().execute(async (trx) => {
        const account = await lockCustomerAccount(trx, id);
        if (account.closed_at) {
          throw new AppError(422, 'ACCOUNT_CLOSED', 'The account is closed.');
        }
        if (body.caseId) {
          const linked = await lockRestrictionCase(trx, body.caseId, account.customer_id);
          if (linked.status === 'CLOSED') {
            throw new AppError(409, 'CASE_CLOSED', 'The related case is closed.');
          }
        }
        if (body.alertId) {
          const alert = await trx
            .selectFrom('alerts')
            .select('id')
            .where('id', '=', body.alertId)
            // The customer the alert is about, or one who reported a payment in it.
            .where((eb) =>
              eb.or([
                eb('customer_id', '=', account.customer_id),
                eb.exists(
                  eb
                    .selectFrom('payment_reports')
                    .select('payment_reports.id')
                    .whereRef('payment_reports.alert_id', '=', 'alerts.id')
                    .where('payment_reports.customer_id', '=', account.customer_id),
                ),
              ]),
            )
            .executeTakeFirst();
          if (!alert) throw new AppError(404, 'NOT_FOUND', 'Related alert not found.');
        }
        const pending = await trx
          .selectFrom('approvals')
          .select('id')
          .where('kind', '=', 'ACCOUNT_RESTRICTION')
          .where('resource_id', '=', id)
          .where('status', '=', 'PENDING')
          .executeTakeFirst();
        if (pending) {
          throw new AppError(409, 'ALREADY_PENDING', 'This account already has a pending request.');
        }
        if (account.restriction === body.target) {
          throw new AppError(409, 'NO_CHANGE', 'The account already has this restriction state.');
        }
        const created = await trx
          .insertInto('approvals')
          .values({
            kind: 'ACCOUNT_RESTRICTION',
            resource_id: id,
            requested_by: auth.userId,
            reason: body.reason,
            payload: JSON.stringify({
              before: account.restriction,
              target: body.target,
              alertId: body.alertId,
              caseId: body.caseId,
            }),
          })
          .returning(['id', 'status', 'version'])
          .executeTakeFirstOrThrow();
        if (body.caseId) {
          await trx
            .insertInto('case_events')
            .values({
              case_id: body.caseId,
              actor_id: auth.userId,
              kind: 'RESTRICTION_REQUESTED',
              body: `Account restriction change to ${body.target} requested. Approval ${created.id}.`,
            })
            .execute();
        }
        await writeAudit(trx, {
          actorId: auth.userId,
          action: 'account.restriction_requested',
          resourceType: 'account',
          resourceId: id,
          metadata: { approvalId: created.id, target: body.target },
          requestId: requestIdOf(req),
        });
        return created;
      });
      res.status(202).json(approval);
    },
  );

  return router;
}
