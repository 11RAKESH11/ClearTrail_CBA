import { compareNames, INTERNAL_BANK_CODE, type NameCheck } from '@cleartrail/core';
import { Router } from 'express';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import { limitBy, SlidingWindowLimiter } from '../auth/rate-limit';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { parse, requestIdOf } from '../http/validate';
import { createSchema } from './beneficiaries';

const HOUR = 60 * 60 * 1000;
const CHECKS_AND_SAVES_PER_HOUR = 40;

/**
 * Tells customers whether a payee's name fits the account. This is advice: it never returns the
 * real name, and a payee can be saved and paid whatever the result. Other banks cannot be checked.
 */
export function payeeNameRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  const own = [authenticate(db, tokens), requirePermission('banking.own')];
  // Slows down guessing a name. Saving counts too, because saved payees are compared as well.
  const limited = limitBy(
    new SlidingWindowLimiter(CHECKS_AND_SAVES_PER_HOUR, HOUR),
    (req) => authOf(req).userId,
  );
  router.post('/', ...own, limited);

  router.post('/name-checks', ...own, limited, async (req, res) => {
    const { userId } = authOf(req);
    const payee = parse(createSchema, req.body);
    const result = await db.transaction().execute(async (trx): Promise<NameCheck> => {
      if (payee.bankCode !== INTERNAL_BANK_CODE) return 'NOT_CHECKED';
      // Saving refuses unknown, closed and own accounts, and says why.
      const account = await trx
        .selectFrom('accounts')
        .innerJoin('customers', 'customers.id', 'accounts.customer_id')
        .innerJoin('users', 'users.id', 'customers.user_id')
        .select(['accounts.id', 'users.full_name as holder'])
        .where('accounts.number', '=', payee.accountNumber)
        .where('accounts.closed_at', 'is', null)
        .where('users.id', '!=', userId)
        .executeTakeFirst();
      if (!account) return 'NOT_CHECKED';

      const compared = compareNames(payee.name, account.holder);
      await writeAudit(trx, {
        actorId: userId,
        action: 'beneficiary.name_checked',
        resourceType: 'account',
        resourceId: account.id,
        metadata: { result: compared },
        requestId: requestIdOf(req),
      });
      return compared;
    });
    res.json({ result });
  });

  /** The same comparison for the payees this customer has saved. */
  router.get('/name-checks', ...own, async (req, res) => {
    const payees = await db
      .selectFrom('beneficiaries')
      .innerJoin('customers as payer', 'payer.id', 'beneficiaries.customer_id')
      .leftJoin('accounts', (join) =>
        join
          .onRef('accounts.number', '=', 'beneficiaries.account_number')
          .on('beneficiaries.bank_code', '=', INTERNAL_BANK_CODE)
          .on('accounts.closed_at', 'is', null),
      )
      .leftJoin('customers as holder', 'holder.id', 'accounts.customer_id')
      .leftJoin('users', 'users.id', 'holder.user_id')
      .select(['beneficiaries.id', 'beneficiaries.name', 'users.full_name as holder'])
      .where('payer.user_id', '=', authOf(req).userId)
      .execute();
    res.json({
      nameChecks: payees.map(({ id, name, holder }) => ({
        beneficiaryId: id,
        result: holder ? compareNames(name, holder) : 'NOT_CHECKED',
      })),
    });
  });

  return router;
}
