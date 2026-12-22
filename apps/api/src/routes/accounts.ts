import { hasPermission, maskAccountNumber } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

const accountFields = [
  'accounts.id',
  'accounts.number',
  'accounts.type',
  'accounts.balance_paise as balancePaise',
  'accounts.restriction',
  'accounts.closed_at as closedAt',
] as const;

const openSchema = z.strictObject({ type: z.enum(['SAVINGS', 'CURRENT']) });
const tellerSchema = openSchema.extend({ customerId: z.string().uuid() });
const forbidden = () =>
  new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.');

export function accountRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  router.use(authenticate(db, tokens));

  router.get('/', requirePermission('banking.own'), async (req, res) => {
    const accounts = await db
      .selectFrom('accounts')
      .innerJoin('customers', 'customers.id', 'accounts.customer_id')
      .select(accountFields)
      .where('customers.user_id', '=', authOf(req).userId)
      .orderBy('accounts.number')
      .execute();
    res.json({
      accounts: accounts.map((account) => ({
        ...account,
        number: maskAccountNumber(account.number),
      })),
    });
  });

  router.get('/:id', async (req, res) => {
    const { role, userId } = authOf(req);
    const own = hasPermission(role, 'banking.own');
    if (!own && !hasPermission(role, 'customers.search')) throw forbidden();

    let query = db
      .selectFrom('accounts')
      .innerJoin('customers', 'customers.id', 'accounts.customer_id')
      .select(accountFields)
      .where('accounts.id', '=', uuidParam(req.params.id));
    if (own) query = query.where('customers.user_id', '=', userId);
    const account = await query.executeTakeFirst();
    if (!account) throw new AppError(404, 'NOT_FOUND', 'Account not found.');
    res.json(account);
  });

  router.post('/', async (req, res) => {
    const { role, userId } = authOf(req);
    const own = hasPermission(role, 'banking.own');
    if (!own && role !== 'TELLER') throw forbidden();
    const { type, customerId } = own
      ? { ...parse(openSchema, req.body), customerId: undefined }
      : parse(tellerSchema, req.body);

    const account = await db.transaction().execute(async (trx) => {
      let customerQuery = trx.selectFrom('customers').select('id');
      if (customerId) {
        customerQuery = customerQuery.where('id', '=', customerId);
      } else {
        customerQuery = customerQuery.where('user_id', '=', userId);
      }
      // Serialize opens for this customer before counting open accounts.
      const customer = await customerQuery.forUpdate().executeTakeFirst();
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');

      const { count } = await trx
        .selectFrom('accounts')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('customer_id', '=', customer.id)
        .where('closed_at', 'is', null)
        .executeTakeFirstOrThrow();
      if (count >= 5)
        throw new AppError(422, 'ACCOUNT_LIMIT', 'You can have up to five open accounts.');

      const opened = await trx
        .insertInto('accounts')
        .values({ customer_id: customer.id, type })
        .returning(accountFields)
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: userId,
        action: 'account.opened',
        resourceType: 'account',
        resourceId: opened.id,
        requestId: requestIdOf(req),
      });
      return opened;
    });
    res.status(201).json(account);
  });

  return router;
}
