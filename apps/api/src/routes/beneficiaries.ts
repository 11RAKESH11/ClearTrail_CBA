import { BANK_CODES, INTERNAL_BANK_CODE, maskAccountNumber } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

export const createSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .refine((name) => {
      const length = [...name].length;
      return length >= 2 && length <= 100 && !name.includes('\0');
    }, 'Enter a name of 2 to 100 characters.'),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{8,18}$/, 'Enter an account number of 8 to 18 digits.'),
  bankCode: z.enum(BANK_CODES),
});

const beneficiaryFields = [
  'beneficiaries.id',
  'beneficiaries.name',
  'beneficiaries.account_number as accountNumber',
  'beneficiaries.bank_code as bankCode',
] as const;

export function beneficiaryRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('banking.own'));

  router.get('/', async (req, res) => {
    const beneficiaries = await db
      .selectFrom('beneficiaries')
      .innerJoin('customers', 'customers.id', 'beneficiaries.customer_id')
      .select(beneficiaryFields)
      .where('customers.user_id', '=', authOf(req).userId)
      .orderBy('beneficiaries.name')
      .orderBy('beneficiaries.id')
      .execute();
    res.json({
      beneficiaries: beneficiaries.map((beneficiary) => ({
        ...beneficiary,
        accountNumber: maskAccountNumber(beneficiary.accountNumber),
      })),
    });
  });

  router.post('/', async (req, res) => {
    const { userId } = authOf(req);
    const body = parse(createSchema, req.body);
    const beneficiary = await db.transaction().execute(async (trx) => {
      const customer = await trx
        .selectFrom('customers')
        .select('id')
        .where('user_id', '=', userId)
        .executeTakeFirst();
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');

      if (body.bankCode === INTERNAL_BANK_CODE) {
        const target = await trx
          .selectFrom('accounts')
          .select('customer_id')
          .where('number', '=', body.accountNumber)
          .where('customer_id', 'is not', null)
          .where('closed_at', 'is', null)
          .executeTakeFirst();
        if (!target) {
          throw new AppError(422, 'INVALID_ACCOUNT', 'Enter an open Demo Bank account.');
        }
        if (target.customer_id === customer.id) {
          throw new AppError(
            422,
            'OWN_ACCOUNT',
            'Choose your account directly when making a transfer.',
          );
        }
      }

      const added = await trx
        .insertInto('beneficiaries')
        .values({
          customer_id: customer.id,
          name: body.name,
          account_number: body.accountNumber,
          bank_code: body.bankCode,
        })
        .onConflict((conflict) =>
          conflict.columns(['customer_id', 'bank_code', 'account_number']).doNothing(),
        )
        .returning(beneficiaryFields)
        .executeTakeFirst();
      if (!added) throw new AppError(409, 'DUPLICATE', 'You already saved this beneficiary.');

      await writeAudit(trx, {
        actorId: userId,
        action: 'beneficiary.added',
        resourceType: 'beneficiary',
        resourceId: added.id,
        requestId: requestIdOf(req),
      });
      return added;
    });
    res.status(201).json(beneficiary);
  });

  router.delete('/:id', async (req, res) => {
    const { userId } = authOf(req);
    const id = uuidParam(req.params.id);
    await db.transaction().execute(async (trx) => {
      const removed = await trx
        .deleteFrom('beneficiaries')
        .where('id', '=', id)
        .where('customer_id', '=', (eb) =>
          eb.selectFrom('customers').select('id').where('user_id', '=', userId),
        )
        .returning('id')
        .executeTakeFirst();
      if (!removed) throw new AppError(404, 'NOT_FOUND', 'Beneficiary not found.');

      await writeAudit(trx, {
        actorId: userId,
        action: 'beneficiary.removed',
        resourceType: 'beneficiary',
        resourceId: id,
        requestId: requestIdOf(req),
      });
    });
    res.sendStatus(204);
  });

  return router;
}
