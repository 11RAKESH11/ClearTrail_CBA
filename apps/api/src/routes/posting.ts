import { PAYMENT_WARNING_ANSWERS, TRANSFER_PURPOSES } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import { postTransaction, type PostingRequest } from '../banking/posting';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf } from '../http/validate';

const uuid = z.string().uuid().toLowerCase();
const keySchema = z.object({ idempotencyKey: uuid });
const amount = z.number().int().positive();
const paymentFields = {
  sourceAccountId: uuid,
  targetAccountId: uuid.optional(),
  beneficiaryId: uuid.optional(),
  amountPaise: amount,
  purposeCode: z.enum(TRANSFER_PURPOSES),
};
const hasOneTarget = (body: { targetAccountId?: string; beneficiaryId?: string }) =>
  Boolean(body.targetAccountId) !== Boolean(body.beneficiaryId);
const oneTarget = {
  path: ['targetAccountId'],
  message: 'Choose an own account or a beneficiary.',
};
export const paymentSchema = z.strictObject(paymentFields).refine(hasOneTarget, oneTarget);
const transferSchema = z
  .strictObject({
    ...paymentFields,
    warning: z.strictObject({ id: uuid, answer: z.enum(PAYMENT_WARNING_ANSWERS) }).optional(),
  })
  .refine(hasOneTarget, oneTarget);
const cashSchema = z.strictObject({
  accountId: uuid,
  kind: z.enum(['DEPOSIT', 'WITHDRAWAL']),
  amountPaise: amount,
  reference: z
    .string()
    .trim()
    .refine(
      (value) => !value.includes('\0') && [...value].length >= 4 && [...value].length <= 40,
      'Enter a reference between 4 and 40 characters.',
    ),
});

export function postingRoutes(db: Db, tokens: TokenService, kind: PostingRequest['kind']) {
  const router = Router();
  router.post(
    '/',
    authenticate(db, tokens),
    requirePermission(kind === 'transfer' ? 'banking.own' : 'cash.post'),
    async (req, res) => {
      const { userId } = authOf(req);
      const requestId = requestIdOf(req);
      try {
        const { idempotencyKey: key } = parse(keySchema, {
          idempotencyKey: req.get('Idempotency-Key'),
        });
        const request: PostingRequest =
          kind === 'transfer'
            ? { kind, body: parse(transferSchema, req.body) }
            : { kind, body: parse(cashSchema, req.body) };
        const { status, response } = await postTransaction(db, { userId, key, requestId }, request);
        res.status(status).json(response);
      } catch (err) {
        if (err instanceof AppError && err.status < 500) {
          await writeAudit(db, {
            actorId: userId,
            action: 'transaction.rejected',
            resourceType: 'transaction',
            requestId,
            metadata: { reason: err.code },
          });
        }
        throw err;
      }
    },
  );
  return router;
}
