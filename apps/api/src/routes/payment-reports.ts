import { PAYMENT_REPORT_REASONS } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import { lockCustomerAccounts } from '../banking/customer-lock';
import type { Db, DbTransaction } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { isReportable } from '../monitoring/payment-reports';
import { lockCustomerAlerts, raiseAlert } from '../monitoring/tasks';

const reportSchema = z.strictObject({
  reason: z.enum(PAYMENT_REPORT_REASONS),
  note: z
    .string()
    .trim()
    .max(1000)
    .refine((value) => !value.includes('\0'))
    .optional(),
  lockAccounts: z.boolean(),
});

/** What the rules found in a payment on one side of it, and the open alert that holds it. */
async function findings(trx: DbTransaction, paymentId: string, customerId: string) {
  const checked = await trx
    .selectFrom('evaluations')
    .leftJoin('alert_evaluations', 'alert_evaluations.evaluation_id', 'evaluations.id')
    .leftJoin('alerts', (join) =>
      join
        .onRef('alerts.id', '=', 'alert_evaluations.alert_id')
        .on('alerts.status', '!=', 'CLOSED'),
    )
    .select(['evaluations.id', 'evaluations.score', 'alerts.id as openAlertId'])
    .where('evaluations.transaction_id', '=', paymentId)
    .where('evaluations.customer_id', '=', customerId)
    .executeTakeFirst();
  if (!checked) return { score: 0, ruleCodes: [], openAlertId: null };
  const matched = await trx
    .selectFrom('evaluation_results')
    .select('code')
    .where('evaluation_id', '=', checked.id)
    .where('matched', '=', true)
    .execute();
  return {
    score: checked.score,
    ruleCodes: matched.map(({ code }) => code),
    openAlertId: checked.openAlertId,
  };
}

/**
 * Lets customers say that something is wrong with a payment they sent.
 *
 * The alert is about the person who was paid. They need looking into, and a confirmed case raises
 * the risk rating of the customer it is about. When the money went to another bank there is nobody
 * else to look into here, so the alert stays with the sender. A report never touches the account
 * of the person who was paid: that takes two members of staff.
 */
export function paymentReportRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  router.post(
    '/:id/report',
    authenticate(db, tokens),
    requirePermission('banking.own'),
    async (req, res) => {
      const { userId } = authOf(req);
      const paymentId = uuidParam(req.params.id);
      const { reason, note, lockAccounts } = parse(reportSchema, req.body);
      const requestId = requestIdOf(req);
      const result = await db.transaction().execute(async (trx) => {
        const payment = await trx
          .selectFrom('transactions as payment')
          .innerJoin('accounts as source', 'source.id', 'payment.source_account_id')
          .innerJoin('accounts as target', 'target.id', 'payment.target_account_id')
          .innerJoin('customers as sender', 'sender.id', 'source.customer_id')
          .select(['payment.type', 'sender.id as sender', 'target.customer_id as receiver'])
          .where('payment.id', '=', paymentId)
          .where('sender.user_id', '=', userId)
          .executeTakeFirst();
        if (!payment) throw new AppError(404, 'NOT_FOUND', 'Payment not found.');
        if (!isReportable(payment)) {
          throw new AppError(
            422,
            'NOT_REPORTABLE',
            'You can report payments you sent to somebody else.',
          );
        }

        const customerId = payment.receiver ?? payment.sender;
        // The worker and other reports about this person wait, so that all of them join one alert.
        await lockCustomerAlerts(trx, customerId);
        const earlier = await trx
          .selectFrom('payment_reports')
          .select('id')
          .where('transaction_id', '=', paymentId)
          .executeTakeFirst();
        if (earlier) {
          throw new AppError(409, 'ALREADY_REPORTED', 'You have already reported this payment.');
        }

        const locked = lockAccounts ? await lockCustomerAccounts(trx, payment.sender) : [];
        const alert = await raiseAlert(trx, {
          customerId,
          level: 'HIGH',
          ...(await findings(trx, paymentId, customerId)),
        });
        const report = await trx
          .insertInto('payment_reports')
          .values({
            transaction_id: paymentId,
            customer_id: payment.sender,
            alert_id: alert.id,
            reason,
            note: note || null,
            accounts_locked: locked.length,
          })
          .returning(['id', 'created_at'])
          .executeTakeFirstOrThrow();

        await writeAudit(trx, {
          actorId: userId,
          action: 'payment.reported',
          resourceType: 'transaction',
          resourceId: paymentId,
          metadata: { reason, alertId: alert.id, lockedAccounts: locked.length },
          requestId,
        });
        for (const accountId of locked) {
          await writeAudit(trx, {
            actorId: userId,
            action: 'account.restriction_changed',
            resourceType: 'account',
            resourceId: accountId,
            metadata: { reportId: report.id, before: 'NONE', target: 'DEBIT' },
            requestId,
          });
        }
        await writeAudit(trx, {
          actorId: null,
          action: alert.created ? 'alert.created' : 'alert.evidence_attached',
          resourceType: 'alert',
          resourceId: alert.id,
          metadata: { reportId: report.id },
          requestId,
        });
        return { reason, reportedAt: report.created_at, lockedAccounts: locked.length };
      });
      // Customers never learn that there is an alert, or whom it is about.
      res.status(201).json(result);
    },
  );

  return router;
}
