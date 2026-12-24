import { STAFF_ROLES } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import { verifyPassword } from '../auth/passwords';
import { limitBy, SlidingWindowLimiter } from '../auth/rate-limit';
import type { SecretBox } from '../auth/secret-box';
import type { TokenService } from '../auth/tokens';
import { authenticatorUri, newSecret, stepOf, toBase32 } from '../auth/totp';
import {
  checkCode,
  codeSchema,
  endSignIns,
  newRecoveryCodes,
  refuseCode,
  twoStepOf,
} from '../auth/two-step';
import type { Db, DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

const SET_UPS = 10;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

const passwordBody = z.strictObject({ password: z.string().min(1).max(1024) });
const codeBody = z.strictObject({ code: codeSchema });
const policyBody = z.strictObject({ staffTwoStep: z.boolean() });
/** The teller says that they looked at an identity document. It is kept in the audit log. */
const identityBody = z.strictObject({ identityChecked: z.literal(true) });

const notOn = () => new AppError(409, 'NOT_ON', 'Two-step sign-in is not on.');

const lockUser = (trx: DbTransaction, userId: string) =>
  trx
    .selectFrom('users')
    .select(['email', 'role', 'password_hash'])
    .where('id', '=', userId)
    .forUpdate()
    .executeTakeFirstOrThrow();

/** Is two-step sign-in compulsory for staff? */
export async function staffPolicy(db: Executor): Promise<boolean> {
  const policy = await db
    .selectFrom('sign_in_policy')
    .select('staff_two_step')
    .executeTakeFirstOrThrow();
  return policy.staff_two_step;
}

/** Two-step sign-in of the signed-in user: turning it on and off, and new recovery codes. */
export function twoStepRoutes(db: Db, tokens: TokenService, secrets: SecretBox): Router {
  const router = Router();
  router.use(authenticate(db, tokens, { allowTwoStepSetUp: true }));

  router.get('/', async (req, res) => {
    const auth = authOf(req);
    const twoStep = await twoStepOf(db, auth.userId);
    res.json({
      since: twoStep?.confirmed_at ?? null,
      recoveryCodesLeft: twoStep?.recovery_hashes.length ?? 0,
      compulsory: auth.role !== 'CUSTOMER' && (await staffPolicy(db)),
    });
  });

  // Somebody who finds an unlocked computer must not be able to add their own phone.
  const passwordLimiter = new SlidingWindowLimiter(SET_UPS, FIFTEEN_MINUTES);
  router.post(
    '/setup',
    limitBy(passwordLimiter, (req) => authOf(req).userId),
    async (req, res) => {
      const { userId } = authOf(req);
      const { password } = parse(passwordBody, req.body);
      const secret = newSecret();
      const email = await db.transaction().execute(async (trx) => {
        const user = await lockUser(trx, userId);
        if (!(await verifyPassword(user.password_hash, password))) {
          throw new AppError(400, 'VALIDATION', 'Some fields are missing or invalid.', [
            { field: 'password', message: 'The password is incorrect.' },
          ]);
        }
        if (await twoStepOf(trx, userId)) {
          throw new AppError(409, 'ALREADY_ON', 'Two-step sign-in is already on.');
        }
        // Counts only after the first right code. Starting again replaces an unfinished set-up.
        const values = { secret: secrets.lock(secret, userId), created_at: new Date() };
        await trx
          .insertInto('two_step_sign_in')
          .values({ user_id: userId, ...values })
          .onConflict((conflict) => conflict.column('user_id').doUpdateSet(values))
          .execute();
        return user.email;
      });
      res.json({ key: toBase32(secret), uri: authenticatorUri(email, secret) });
    },
  );

  router.post('/confirm', async (req, res) => {
    const { userId, familyId } = authOf(req);
    const { code } = parse(codeBody, req.body);
    const now = new Date();
    const recoveryCodes = await db.transaction().execute(async (trx) => {
      await lockUser(trx, userId);
      const started = await trx
        .selectFrom('two_step_sign_in')
        .select('secret')
        .where('user_id', '=', userId)
        .where('confirmed_at', 'is', null)
        .executeTakeFirst();
      const secret = started && secrets.open(started.secret, userId);
      if (!secret) throw new AppError(409, 'NOT_STARTED', 'Please start the set-up again.');
      const step = stepOf(secret, code, now);
      if (step === null) return null;
      const recovery = await newRecoveryCodes();
      await trx
        .updateTable('two_step_sign_in')
        .set({ confirmed_at: now, last_step: step, recovery_hashes: recovery.hashes })
        .where('user_id', '=', userId)
        .execute();
      // Whoever else is signed in as this user came in without a code.
      await endSignIns(trx, userId, now, familyId);
      await writeAudit(trx, {
        actorId: userId,
        action: 'auth.two_step_on',
        resourceType: 'user',
        resourceId: userId,
        requestId: requestIdOf(req),
      });
      return recovery.codes;
    });
    if (!recoveryCodes) return refuseCode(res, { kind: 'wrong', code: 'PHONE' }, now);
    res.json({ recoveryCodes });
  });

  router.post('/recovery-codes', async (req, res) => {
    const { userId } = authOf(req);
    const { code } = parse(codeBody, req.body);
    const now = new Date();
    const requestId = requestIdOf(req);
    const result = await db.transaction().execute(async (trx) => {
      if (!(await twoStepOf(trx, userId))) throw notOn();
      const check = await checkCode(trx, secrets, { userId, code, now, requestId });
      if (check.kind !== 'right') return check;
      const recovery = await newRecoveryCodes();
      await trx
        .updateTable('two_step_sign_in')
        .set({ recovery_hashes: recovery.hashes })
        .where('user_id', '=', userId)
        .execute();
      await writeAudit(trx, {
        actorId: userId,
        action: 'auth.recovery_codes_renewed',
        resourceType: 'user',
        resourceId: userId,
        metadata: { with: check.code },
        requestId,
      });
      return { ...check, recoveryCodes: recovery.codes };
    });
    if (result.kind !== 'right') return refuseCode(res, result, now);
    res.json({ recoveryCodes: result.recoveryCodes });
  });

  router.post('/off', async (req, res) => {
    const { userId, role } = authOf(req);
    const { code } = parse(codeBody, req.body);
    const now = new Date();
    const requestId = requestIdOf(req);
    const result = await db.transaction().execute(async (trx) => {
      if (!(await twoStepOf(trx, userId))) throw notOn();
      if (role !== 'CUSTOMER' && (await staffPolicy(trx))) {
        throw new AppError(409, 'COMPULSORY', 'Two-step sign-in is compulsory for staff.');
      }
      const check = await checkCode(trx, secrets, { userId, code, now, requestId });
      if (check.kind !== 'right') return check;
      await trx.deleteFrom('two_step_sign_in').where('user_id', '=', userId).execute();
      await writeAudit(trx, {
        actorId: userId,
        action: 'auth.two_step_off',
        resourceType: 'user',
        resourceId: userId,
        metadata: { with: check.code },
        requestId,
      });
      return check;
    });
    if (result.kind !== 'right') return refuseCode(res, result, now);
    res.status(204).end();
  });

  return router;
}

/** For staff: help after a lost phone, and the rule for all staff. */
export function twoStepStaffRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  /** Turns it off for somebody who lost their phone and their recovery codes. */
  async function reset(userId: string, by: { actorId: string; requestId: string }, metadata = {}) {
    const now = new Date();
    await db.transaction().execute(async (trx) => {
      await lockUser(trx, userId);
      if (!(await twoStepOf(trx, userId))) throw notOn();
      await trx.deleteFrom('two_step_sign_in').where('user_id', '=', userId).execute();
      // The lost phone may still be signed in.
      await endSignIns(trx, userId, now);
      await writeAudit(trx, {
        ...by,
        action: 'user.two_step_reset',
        resourceType: 'user',
        resourceId: userId,
        metadata,
      });
    });
  }

  async function userOfCustomer(id: unknown) {
    const customer = await db
      .selectFrom('customers')
      .select('user_id')
      .where('id', '=', uuidParam(id))
      .executeTakeFirst();
    if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
    return customer.user_id;
  }

  router.get(
    '/customers/:id/two-step',
    authenticate(db, tokens),
    requirePermission('customers.signin.reset'),
    async (req, res) => {
      const twoStep = await twoStepOf(db, await userOfCustomer(req.params.id));
      res.json({ on: Boolean(twoStep) });
    },
  );

  router.post(
    '/customers/:id/two-step/reset',
    authenticate(db, tokens),
    requirePermission('customers.signin.reset'),
    async (req, res) => {
      const identity = parse(identityBody, req.body);
      const customerUserId = await userOfCustomer(req.params.id);
      const by = { actorId: authOf(req).userId, requestId: requestIdOf(req) };
      await reset(customerUserId, by, identity);
      res.status(204).end();
    },
  );

  router.post(
    '/admin/users/:id/two-step/reset',
    authenticate(db, tokens),
    requirePermission('users.manage'),
    async (req, res) => {
      const id = uuidParam(req.params.id);
      const { userId } = authOf(req);
      if (id === userId) {
        throw new AppError(409, 'SELF_CHANGE', 'Another administrator has to do this for you.');
      }
      const staff = await db
        .selectFrom('users')
        .select('id')
        .where('id', '=', id)
        .where('role', 'in', [...STAFF_ROLES])
        .executeTakeFirst();
      if (!staff) throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
      await reset(id, { actorId: userId, requestId: requestIdOf(req) });
      res.status(204).end();
    },
  );

  router.patch(
    '/admin/sign-in-policy',
    authenticate(db, tokens),
    requirePermission('users.manage'),
    async (req, res) => {
      const { userId } = authOf(req);
      const { staffTwoStep } = parse(policyBody, req.body);
      await db.transaction().execute(async (trx) => {
        // Otherwise the administrator could be locked out by their own rule.
        if (staffTwoStep && !(await twoStepOf(trx, userId))) {
          throw new AppError(
            409,
            'SET_UP_FIRST',
            'Turn on two-step sign-in for yourself first. You find it in the menu under your name.',
          );
        }
        await trx.updateTable('sign_in_policy').set({ staff_two_step: staffTwoStep }).execute();
        await writeAudit(trx, {
          actorId: userId,
          action: 'sign_in_policy.changed',
          resourceType: 'sign_in_policy',
          metadata: { staffTwoStep },
          requestId: requestIdOf(req),
        });
      });
      res.json({ staffTwoStep });
    },
  );

  return router;
}
