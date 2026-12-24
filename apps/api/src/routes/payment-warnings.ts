import { findUnusualPayment, type UnusualPayment } from '@cleartrail/core';
import { Router } from 'express';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import { limitBy, SlidingWindowLimiter } from '../auth/rate-limit';
import type { TokenService } from '../auth/tokens';
import { resolveAccounts } from '../banking/posting';
import type { Db, DbTransaction } from '../db/database';
import { parse, requestIdOf } from '../http/validate';
import { paymentSchema } from './posting';

const HOUR = 60 * 60 * 1000;
const CHECKS_PER_HOUR = 60;

/**
 * Tells customers whether a payment is unusual for them before they make it. This is advice, and
 * a payment can be made whatever the result. It looks only at the customer's own payments, and
 * never hints at what the bank knows about the payee: the person asking could be the payee.
 */
export function paymentWarningRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  const limited = limitBy(
    new SlidingWindowLimiter(CHECKS_PER_HOUR, HOUR),
    (req) => authOf(req).userId,
  );
  router.post(
    '/checks',
    authenticate(db, tokens),
    requirePermission('banking.own'),
    limited,
    async (req, res) => {
      const { userId } = authOf(req);
      const body = parse(paymentSchema, req.body);
      const warning = await db.transaction().execute(async (trx) => {
        const { source, target, external } = await resolveAccounts(
          trx,
          { kind: 'transfer', body },
          userId,
        );
        if (target.customer_id === source.customer_id) return null;
        const payment = {
          source_account_id: source.id,
          target_account_id: target.id,
          external_bank_code: external?.bankCode ?? null,
          external_account_number: external?.accountNumber ?? null,
          amount_paise: body.amountPaise,
        };
        const unusual = await checkPayment(trx, payment);
        if (!unusual) return null;

        const facts = {
          reason: unusual.reason,
          recent_paise: unusual.recentPaise,
          usual_paise: unusual.usualPaise,
          largest_paise: unusual.largestPaise,
        };
        // Going back and looking at the same payment again is not a new warning.
        const seen = await trx
          .updateTable('payment_warnings')
          .set(facts)
          .where('source_account_id', '=', payment.source_account_id)
          .where('target_account_id', '=', payment.target_account_id)
          .where('external_bank_code', 'is not distinct from', payment.external_bank_code)
          .where('external_account_number', 'is not distinct from', payment.external_account_number)
          .where('amount_paise', '=', payment.amount_paise)
          .where('transaction_id', 'is', null)
          .where('created_at', '>', new Date(Date.now() - HOUR))
          .returning('id')
          .executeTakeFirst();
        if (seen) return { id: seen.id, ...unusual };

        const { id } = await trx
          .insertInto('payment_warnings')
          .values({ ...payment, ...facts })
          .returning('id')
          .executeTakeFirstOrThrow();
        await writeAudit(trx, {
          actorId: userId,
          action: 'payment.warned',
          resourceType: 'payment_warning',
          resourceId: id,
          metadata: { reason: unusual.reason },
          requestId: requestIdOf(req),
        });
        return { id, ...unusual };
      });
      res.json({ warning });
    },
  );
  return router;
}

/** Compares a payment with everything this customer sent to other people before. */
async function checkPayment(
  trx: DbTransaction,
  payment: {
    source_account_id: string;
    target_account_id: string;
    external_bank_code: string | null;
    external_account_number: string | null;
    amount_paise: number;
  },
): Promise<UnusualPayment | null> {
  const payer = await trx
    .selectFrom('accounts')
    .innerJoin('customers', 'customers.id', 'accounts.customer_id')
    .select([
      'customers.id',
      'customers.declared_monthly_turnover_paise as monthlyIncomePaise',
      'accounts.balance_paise',
      'accounts.restriction',
      'accounts.closed_at',
    ])
    .where('accounts.id', '=', payment.source_account_id)
    .executeTakeFirstOrThrow();
  // A payment that cannot be made needs no warning. Trying to make it says why.
  if (payer.closed_at || payer.restriction !== 'NONE') return null;
  if (payer.balance_paise < payment.amount_paise) return null;

  const earlier = await trx
    .selectFrom('transactions as sent')
    .innerJoin('accounts as source', 'source.id', 'sent.source_account_id')
    .innerJoin('accounts as target', 'target.id', 'sent.target_account_id')
    .leftJoin('payment_reports as report', 'report.transaction_id', 'sent.id')
    .select([
      'sent.posted_at',
      'sent.amount_paise',
      'sent.target_account_id',
      'sent.external_bank_code',
      'sent.external_account_number',
      'report.id as report_id',
    ])
    .where('source.customer_id', '=', payer.id)
    .where('target.customer_id', 'is distinct from', payer.id)
    .where('sent.type', 'in', ['TRANSFER', 'PAYMENT'])
    .execute();
  return findUnusualPayment(
    { atMs: Date.now(), amountPaise: payment.amount_paise, payee: payeeOf(payment) },
    {
      monthlyIncomePaise: payer.monthlyIncomePaise,
      earlier: earlier.map((sent) => ({
        atMs: sent.posted_at.getTime(),
        amountPaise: sent.amount_paise,
        payee: payeeOf(sent),
        reported: sent.report_id !== null,
      })),
    },
  );
}

/** Payments to other banks all go through one account, so those payees are told apart by number. */
function payeeOf(payment: {
  target_account_id: string;
  external_bank_code: string | null;
  external_account_number: string | null;
}) {
  return payment.external_account_number
    ? `${payment.external_bank_code} ${payment.external_account_number}`
    : payment.target_account_id;
}
