import { formatPaise, MAX_TRANSACTION_PAISE } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import { writePosting } from '../banking/posting';
import type { Db, DbTransaction } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

const amountPaise = z.int().min(1).max(MAX_TRANSACTION_PAISE);
const requestSchema = z.strictObject({
  amountPaise,
  reason: z
    .string()
    .trim()
    .min(20)
    .max(1000)
    .refine((value) => !value.includes('\0')),
  caseId: z.uuid().optional(),
});
const payloadSchema = z.object({ amountPaise, caseId: z.uuid().optional() });

type Refund = Awaited<ReturnType<typeof lockRefund>>;

/**
 * Reads a reported payment and locks everything a refund of it touches, in the same order as other
 * postings and decisions: both customers, both accounts, the case.
 */
async function lockRefund(trx: DbTransaction, paymentId: string, caseId?: string) {
  const payment = await trx
    .selectFrom('transactions as payment')
    .innerJoin('accounts as source', 'source.id', 'payment.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'payment.target_account_id')
    .leftJoin('payment_reports as report', 'report.transaction_id', 'payment.id')
    .leftJoin('customers as sender', 'sender.id', 'report.customer_id')
    .leftJoin('users as sender_user', 'sender_user.id', 'sender.user_id')
    .select([
      'payment.amount_paise as paidPaise',
      'payment.source_account_id as sourceId',
      'payment.target_account_id as targetId',
      'report.alert_id as alertId',
      'sender.id as senderId',
      'sender_user.full_name as senderName',
      'target.customer_id as receiverId',
    ])
    .where('payment.id', '=', paymentId)
    .executeTakeFirst();
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'Payment not found.');
  const { alertId, senderId, senderName, receiverId } = payment;
  if (!alertId || !senderId || !senderName) {
    throw new AppError(
      422,
      'NOT_REFUNDABLE',
      'Only a payment that the customer reported can be refunded.',
    );
  }
  if (!receiverId) {
    throw new AppError(
      422,
      'NOT_REFUNDABLE',
      'This money went to another bank, so it cannot be refunded from here.',
    );
  }

  await trx
    .selectFrom('customers')
    .select('id')
    .where('id', 'in', [senderId, receiverId])
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const accounts = await trx
    .selectFrom('accounts')
    .select(['id', 'customer_id', 'balance_paise', 'restriction', 'closed_at'])
    .where('id', 'in', [payment.sourceId, payment.targetId])
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const linked =
    caseId &&
    (await trx
      .selectFrom('cases')
      .select('status')
      .where('id', '=', caseId)
      .where('customer_id', 'in', [senderId, receiverId])
      .forUpdate()
      .executeTakeFirst());
  if (caseId && !linked) throw new AppError(404, 'NOT_FOUND', 'Related case not found.');
  const refunded = await trx
    .selectFrom('transactions')
    .select('id')
    .where('refund_of', '=', paymentId)
    .executeTakeFirst();
  return {
    paymentId,
    alertId,
    caseId,
    caseClosed: linked ? linked.status === 'CLOSED' : false,
    senderName,
    paidPaise: payment.paidPaise,
    refunded: Boolean(refunded),
    /** The account that received the payment. The money goes back the way it came. */
    from: accounts.find(({ id }) => id === payment.targetId)!,
    to: accounts.find(({ id }) => id === payment.sourceId)!,
  };
}

/** Throws the reason why this amount cannot be refunded now. Asked on request and on approval. */
function checkRefund({ from, to, paidPaise, refunded }: Refund, amount: number) {
  if (refunded) {
    throw new AppError(409, 'ALREADY_REFUNDED', 'This payment was already refunded.');
  }
  if (from.closed_at) {
    throw new AppError(422, 'ACCOUNT_CLOSED', 'The account that received the money is closed.');
  }
  // Otherwise the money could be gone before a supervisor has decided.
  if (from.restriction === 'NONE') {
    throw new AppError(
      409,
      'NOT_FROZEN',
      'The account that received the money is not frozen. Freeze it before the refund.',
    );
  }
  if (to.closed_at || to.restriction === 'FULL') {
    throw new AppError(
      422,
      'PAYMENT_NOT_COMPLETED',
      'The account the money came from cannot take it back, because it is closed or fully frozen.',
    );
  }
  if (amount > paidPaise) {
    throw new AppError(422, 'LIMIT', 'A refund cannot be more than the payment.');
  }
  if (amount > from.balance_paise) {
    throw new AppError(
      422,
      'INSUFFICIENT_FUNDS',
      `Only ${formatPaise(from.balance_paise)} is left in the account that received the money.`,
    );
  }
}

async function addCaseEvent(
  trx: DbTransaction,
  { caseId }: Refund,
  event: { actorId: string; kind: string; body: string },
) {
  if (!caseId) return;
  await trx
    .insertInto('case_events')
    .values({ case_id: caseId, actor_id: event.actorId, kind: event.kind, body: event.body })
    .execute();
}

/** Locks what a waiting request is about, before the request itself is locked. */
export function lockRefundRequest(trx: DbTransaction, paymentId: string, payload: unknown) {
  return lockRefund(trx, paymentId, payloadSchema.parse(payload).caseId);
}

/**
 * Moves the money if the supervisor approves. The account that pays is frozen: an approved refund
 * is the only thing that can take money out of it.
 */
export async function decideRefund(
  trx: DbTransaction,
  refund: Refund,
  payload: unknown,
  decision: {
    approves: boolean;
    approvalId: string;
    requestedBy: string;
    deciderId: string;
    requestId: string;
  },
) {
  const { approvalId, deciderId: actorId } = decision;
  const { amountPaise: amount } = payloadSchema.parse(payload);
  if (!decision.approves) {
    await addCaseEvent(trx, refund, {
      actorId,
      // "Refund returned" would read as if the money had moved.
      kind: 'REFUND_REQUEST_RETURNED',
      body: `Refund of ${formatPaise(amount)} to ${refund.senderName} not approved. Approval ${approvalId}.`,
    });
    return;
  }
  checkRefund(refund, amount);
  const posted = await writePosting(trx, {
    type: 'REFUND',
    channel: 'BANK',
    amountPaise: amount,
    source: refund.from,
    target: refund.to,
    initiatedBy: decision.requestedBy,
    refundOf: refund.paymentId,
    // Neither customer did this, so the rules must not read it as spending or as income.
    customerIds: [],
  });
  if (!posted) throw new Error('A refund has no reference that could be in use.');
  await addCaseEvent(trx, refund, {
    actorId,
    kind: 'REFUND_APPROVED',
    body: `${formatPaise(amount)} refunded to ${refund.senderName}. Approval ${approvalId}.`,
  });
  await writeAudit(trx, {
    actorId,
    action: 'transaction.posted',
    resourceType: 'transaction',
    resourceId: posted.id,
    metadata: { type: 'REFUND', refundOf: refund.paymentId, approvalId },
    requestId: decision.requestId,
  });
}

/** Lets staff ask for money to go back to a customer who reported a payment. */
export function refundRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  router.post(
    '/:id/refund-requests',
    authenticate(db, tokens),
    requirePermission('refunds.request'),
    async (req, res) => {
      const { userId: actorId } = authOf(req);
      const paymentId = uuidParam(req.params.id);
      const { amountPaise: amount, reason, caseId } = parse(requestSchema, req.body);
      const approval = await db.transaction().execute(async (trx) => {
        const refund = await lockRefund(trx, paymentId, caseId);
        if (refund.caseClosed) {
          throw new AppError(409, 'CASE_CLOSED', 'The related case is closed.');
        }
        const waiting = await trx
          .selectFrom('approvals')
          .select('id')
          .where('kind', '=', 'PAYMENT_REFUND')
          .where('resource_id', '=', paymentId)
          .where('status', '=', 'PENDING')
          .executeTakeFirst();
        if (waiting) {
          throw new AppError(
            409,
            'ALREADY_PENDING',
            'A refund of this payment already waits for a supervisor.',
          );
        }
        checkRefund(refund, amount);
        const created = await trx
          .insertInto('approvals')
          .values({
            kind: 'PAYMENT_REFUND',
            resource_id: paymentId,
            requested_by: actorId,
            reason,
            payload: JSON.stringify({ amountPaise: amount, alertId: refund.alertId, caseId }),
          })
          .returning(['id', 'status', 'version'])
          .executeTakeFirstOrThrow();
        await addCaseEvent(trx, refund, {
          actorId,
          kind: 'REFUND_REQUESTED',
          body: `Refund of ${formatPaise(amount)} to ${refund.senderName} requested. Approval ${created.id}.`,
        });
        await writeAudit(trx, {
          actorId,
          action: 'payment.refund_requested',
          resourceType: 'transaction',
          resourceId: paymentId,
          metadata: { approvalId: created.id, amountPaise: amount },
          requestId: requestIdOf(req),
        });
        return created;
      });
      res.status(202).json(approval);
    },
  );

  return router;
}
