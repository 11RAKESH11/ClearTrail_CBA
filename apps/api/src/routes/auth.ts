import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { OCCUPATION_CODES, passwordProblem, type Role } from '@cleartrail/core';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf } from '../auth/middleware';
import { hashPassword, verifyDummy, verifyPassword } from '../auth/passwords';
import { limitByIp, type SlidingWindowLimiter } from '../auth/rate-limit';
import {
  ACCESS_TOKEN_SECONDS,
  hashRefreshToken,
  newRefreshToken,
  SESSION_SECONDS,
  type TokenService,
} from '../auth/tokens';
import type { Db, Executor } from '../db/database';
import { readCookie } from '../http/cookies';
import { AppError } from '../http/errors';
import { parse, requestIdOf } from '../http/validate';
import { customerRisk } from '../monitoring/risk';

export const REFRESH_COOKIE = 'ct_refresh';
const COOKIE_PATH = '/api/v1/auth';
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_UNKNOWN_LOGINS = 10_000;

interface LoginFailureState {
  failed_count: number;
  failed_window_started_at: Date | null;
  locked_until: Date | null;
}

function recordFailure(state: LoginFailureState | undefined, now: Date) {
  const windowStartedAt = state?.failed_window_started_at;
  const sameWindow =
    windowStartedAt && now.getTime() - windowStartedAt.getTime() < FAILURE_WINDOW_MS;
  const count = (sameWindow ? state.failed_count : 0) + 1;
  const lockedUntil = count >= FAILURE_LIMIT ? new Date(now.getTime() + LOCK_MS) : null;
  return {
    count,
    state: {
      failed_count: lockedUntil ? 0 : count,
      failed_window_started_at: lockedUntil ? null : sameWindow ? windowStartedAt : now,
      locked_until: lockedUntil,
    },
  };
}

export interface AuthRouteDeps {
  db: Db;
  tokens: TokenService;
  appOrigin: string;
  cookieSecure: boolean;
  loginLimiter: SlidingWindowLimiter;
  registerLimiter: SlidingWindowLimiter;
}

const email = z.email().max(254).trim();

const registerSchema = z
  .object({
    email,
    password: z.string().max(1024),
    fullName: z.string().trim().min(2).max(100),
    phone: z.string().regex(/^\d{10}$/, 'Enter a 10-digit phone number'),
    occupationCode: z.enum(OCCUPATION_CODES),
    declaredMonthlyTurnoverPaise: z.number().int().min(0).max(10_000_000_000_00),
  })
  .strict();

const loginSchema = z.object({ email, password: z.string().min(1).max(1024) }).strict();

const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(1024), newPassword: z.string().max(1024) })
  .strict();

interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

function checkPassword(password: string, field: string) {
  const problem = passwordProblem(password);
  if (problem) {
    throw new AppError(400, 'VALIDATION', 'Some fields are missing or invalid.', [
      { field, message: problem },
    ]);
  }
}

export function authRoutes(deps: AuthRouteDeps): Router {
  const { db, tokens } = deps;
  const router = Router();
  // Give unknown identifiers the same temporary throttle as real accounts.
  const missingLogins = new Map<string, LoginFailureState>();
  const loginFingerprintKey = randomBytes(32);

  function setRefreshCookie(res: Response, token: string, expiresAt: Date) {
    res.cookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: deps.cookieSecure,
      sameSite: 'strict',
      path: COOKIE_PATH,
      expires: expiresAt,
    });
  }

  function clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      secure: deps.cookieSecure,
      sameSite: 'strict',
      path: COOKIE_PATH,
    });
  }

  /** Cookie-authenticated endpoints accept only requests from the web app's own origin. */
  function checkOrigin(req: Request) {
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== deps.appOrigin) {
      throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Request origin is not allowed.');
    }
  }

  async function startSession(trx: Executor, userId: string, familyId: string, expiresAt: Date) {
    const refreshToken = newRefreshToken();
    await trx
      .insertInto('sessions')
      .values({
        user_id: userId,
        family_id: familyId,
        token_hash: hashRefreshToken(refreshToken),
        expires_at: expiresAt,
      })
      .execute();
    return refreshToken;
  }

  async function sessionResponse(user: PublicUser, familyId: string) {
    return {
      accessToken: await tokens.signAccess({ userId: user.id, familyId, role: user.role }),
      expiresIn: ACCESS_TOKEN_SECONDS,
      user,
    };
  }

  router.post('/register', limitByIp(deps.registerLimiter), async (req, res) => {
    const raw: unknown = req.body;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new AppError(400, 'VALIDATION', 'The request body must be a JSON object.');
    }
    // Public registration always creates a customer; a supplied role is ignored (BR-01).
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { role: _ignored, ...rest } = raw as Record<string, unknown>;
    const body = parse(registerSchema, rest);
    checkPassword(body.password, 'password');

    // Hash before checking for duplicates so both paths take similar time.
    const passwordHash = await hashPassword(body.password);
    await db.transaction().execute(async (trx) => {
      const user = await trx
        .insertInto('users')
        .values({
          email: body.email,
          full_name: body.fullName,
          role: 'CUSTOMER',
          password_hash: passwordHash,
        })
        .onConflict((oc) => oc.column('email').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!user) {
        await writeAudit(trx, {
          actorId: null,
          action: 'auth.register_duplicate',
          resourceType: 'user',
          requestId: requestIdOf(req),
        });
        return;
      }
      const customer = await trx
        .insertInto('customers')
        .values({
          user_id: user.id,
          phone: body.phone,
          occupation_code: body.occupationCode,
          declared_monthly_turnover_paise: body.declaredMonthlyTurnoverPaise,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('accounts')
        .values({ customer_id: customer.id, type: 'SAVINGS' })
        .execute();
      await customerRisk(trx, customer.id, new Date());
      await writeAudit(trx, {
        actorId: user.id,
        action: 'auth.registered',
        resourceType: 'user',
        resourceId: user.id,
        requestId: requestIdOf(req),
      });
    });

    // Identical response whether or not the email was already registered (BR-01).
    res.status(202).json({
      message:
        'Registration received. If this email was not already registered, you can now sign in.',
    });
  });

  router.post('/login', limitByIp(deps.loginLimiter), async (req, res) => {
    const body = parse(loginSchema, req.body);
    const now = new Date();
    const requestId = requestIdOf(req);

    const outcome = await db.transaction().execute(async (trx) => {
      const user = await trx
        .selectFrom('users')
        .selectAll()
        .where('email', '=', body.email)
        .forUpdate()
        .executeTakeFirst();

      if (!user) {
        const key = createHmac('sha256', loginFingerprintKey)
          .update(body.email.toLowerCase())
          .digest('hex');
        const previous = missingLogins.get(key);
        const lockedUntil = previous?.locked_until;
        const locked = lockedUntil != null && lockedUntil > now;
        if (!locked) {
          if (!previous && missingLogins.size >= MAX_UNKNOWN_LOGINS) {
            const oldest = missingLogins.keys().next().value;
            if (oldest) missingLogins.delete(oldest);
          }
          const { state } = recordFailure(previous, now);
          missingLogins.delete(key);
          missingLogins.set(key, state);
          await verifyDummy(body.password);
        }
        await writeAudit(trx, {
          actorId: null,
          action: locked ? 'auth.login_blocked' : 'auth.login_failed',
          resourceType: 'user',
          metadata: { reason: 'UNKNOWN_EMAIL' },
          requestId,
        });
        return locked && lockedUntil
          ? { kind: 'locked' as const, until: lockedUntil }
          : { kind: 'failed' as const };
      }

      if (user.locked_until && user.locked_until > now) {
        await writeAudit(trx, {
          actorId: user.id,
          action: 'auth.login_blocked',
          resourceType: 'user',
          resourceId: user.id,
          requestId,
        });
        return { kind: 'locked' as const, until: user.locked_until };
      }

      const valid = await verifyPassword(user.password_hash, body.password);
      if (!valid || user.status !== 'ACTIVE') {
        const { count, state } = recordFailure(user, now);
        await trx.updateTable('users').set(state).where('id', '=', user.id).execute();
        await writeAudit(trx, {
          actorId: user.id,
          action: state.locked_until ? 'auth.locked_out' : 'auth.login_failed',
          resourceType: 'user',
          resourceId: user.id,
          metadata: { reason: valid ? 'DISABLED' : 'BAD_PASSWORD', failures: count },
          requestId,
        });
        return { kind: 'failed' as const };
      }

      await trx
        .updateTable('users')
        .set({ failed_count: 0, failed_window_started_at: null, locked_until: null })
        .where('id', '=', user.id)
        .execute();
      const familyId = randomUUID();
      const expiresAt = new Date(now.getTime() + SESSION_SECONDS * 1000);
      const refreshToken = await startSession(trx, user.id, familyId, expiresAt);
      await writeAudit(trx, {
        actorId: user.id,
        action: 'auth.login_succeeded',
        resourceType: 'user',
        resourceId: user.id,
        requestId,
      });
      const publicUser: PublicUser = {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: user.must_change_password,
      };
      return { kind: 'ok' as const, user: publicUser, familyId, refreshToken, expiresAt };
    });

    if (outcome.kind === 'locked') {
      const wait = Math.ceil((outcome.until.getTime() - now.getTime()) / 1000);
      res.setHeader('Retry-After', String(wait));
      throw new AppError(
        429,
        'ACCOUNT_LOCKED',
        'Too many failed attempts. Please try again later.',
      );
    }
    if (outcome.kind === 'failed') {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.');
    }
    setRefreshCookie(res, outcome.refreshToken, outcome.expiresAt);
    res.json(await sessionResponse(outcome.user, outcome.familyId));
  });

  router.post('/refresh', async (req, res) => {
    checkOrigin(req);
    const token = readCookie(req, REFRESH_COOKIE);
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');
    const tokenHash = hashRefreshToken(token);
    const now = new Date();

    const outcome = await db.transaction().execute(async (trx) => {
      const session = await trx
        .selectFrom('sessions')
        .select('user_id')
        .where('token_hash', '=', tokenHash)
        .executeTakeFirst();
      if (!session) return null;

      // Take the same user lock as logout, password changes and disabling before rotating.
      const user = await trx
        .selectFrom('users')
        .select(['id', 'email', 'full_name', 'role', 'status', 'must_change_password'])
        .where('id', '=', session.user_id)
        .forUpdate()
        .executeTakeFirst();
      if (!user || user.status !== 'ACTIVE') return null;

      const current = await trx
        .updateTable('sessions')
        .set({ revoked_at: now, revoke_reason: 'ROTATED' })
        .where('token_hash', '=', tokenHash)
        .where('revoked_at', 'is', null)
        .where('expires_at', '>', now)
        .returningAll()
        .executeTakeFirst();

      if (!current) {
        // A token that was already rotated is being replayed: assume theft and end the sign-in.
        const old = await trx
          .selectFrom('sessions')
          .select(['family_id', 'user_id', 'revoke_reason'])
          .where('token_hash', '=', tokenHash)
          .executeTakeFirst();
        if (old?.revoke_reason === 'ROTATED') {
          await trx
            .updateTable('sessions')
            .set({ revoked_at: now, revoke_reason: 'REUSE' })
            .where('family_id', '=', old.family_id)
            .where('revoked_at', 'is', null)
            .execute();
          await writeAudit(trx, {
            actorId: old.user_id,
            action: 'auth.refresh_reuse_detected',
            resourceType: 'session',
            resourceId: old.family_id,
            requestId: requestIdOf(req),
          });
        }
        return null;
      }

      const refreshToken = await startSession(trx, user.id, current.family_id, current.expires_at);
      return {
        refreshToken,
        familyId: current.family_id,
        expiresAt: current.expires_at,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          mustChangePassword: user.must_change_password,
        },
      };
    });

    if (!outcome) {
      clearRefreshCookie(res);
      throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');
    }
    setRefreshCookie(res, outcome.refreshToken, outcome.expiresAt);
    res.json(await sessionResponse(outcome.user, outcome.familyId));
  });

  router.post('/logout', async (req, res) => {
    checkOrigin(req);
    const token = readCookie(req, REFRESH_COOKIE);
    if (token) {
      await db.transaction().execute(async (trx) => {
        const session = await trx
          .selectFrom('sessions')
          .select(['family_id', 'user_id'])
          .where('token_hash', '=', hashRefreshToken(token))
          .executeTakeFirst();
        if (!session) return;
        await trx
          .selectFrom('users')
          .select('id')
          .where('id', '=', session.user_id)
          .forUpdate()
          .executeTakeFirstOrThrow();
        const revoked = await trx
          .updateTable('sessions')
          .set({ revoked_at: new Date(), revoke_reason: 'LOGOUT' })
          .where('family_id', '=', session.family_id)
          .where('revoked_at', 'is', null)
          .executeTakeFirst();
        if (Number(revoked.numUpdatedRows) > 0) {
          await writeAudit(trx, {
            actorId: session.user_id,
            action: 'auth.logout',
            resourceType: 'session',
            resourceId: session.family_id,
            requestId: requestIdOf(req),
          });
        }
      });
    }
    clearRefreshCookie(res);
    res.status(204).end();
  });

  router.post(
    '/change-password',
    authenticate(db, tokens, { allowPasswordChange: true }),
    async (req, res) => {
      const auth = authOf(req);
      const body = parse(changePasswordSchema, req.body);
      checkPassword(body.newPassword, 'newPassword');
      if (body.newPassword === body.currentPassword) {
        throw new AppError(400, 'VALIDATION', 'Some fields are missing or invalid.', [
          { field: 'newPassword', message: 'Choose a password different from the current one.' },
        ]);
      }
      await db.transaction().execute(async (trx) => {
        const user = await trx
          .selectFrom('users')
          .select('password_hash')
          .where('id', '=', auth.userId)
          .forUpdate()
          .executeTakeFirstOrThrow();
        if (!(await verifyPassword(user.password_hash, body.currentPassword))) {
          throw new AppError(400, 'VALIDATION', 'Some fields are missing or invalid.', [
            { field: 'currentPassword', message: 'The current password is incorrect.' },
          ]);
        }
        const passwordHash = await hashPassword(body.newPassword);
        await trx
          .updateTable('users')
          .set((eb) => ({
            password_hash: passwordHash,
            must_change_password: false,
            updated_at: new Date(),
            version: eb('version', '+', 1),
          }))
          .where('id', '=', auth.userId)
          .execute();
        // End every other sign-in; this one continues.
        await trx
          .updateTable('sessions')
          .set({ revoked_at: new Date(), revoke_reason: 'PASSWORD_CHANGE' })
          .where('user_id', '=', auth.userId)
          .where('family_id', '!=', auth.familyId)
          .where('revoked_at', 'is', null)
          .execute();
        await writeAudit(trx, {
          actorId: auth.userId,
          action: 'auth.password_changed',
          resourceType: 'user',
          resourceId: auth.userId,
          requestId: requestIdOf(req),
        });
      });
      res.status(204).end();
    },
  );

  return router;
}

export function meRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.get('/', authenticate(db, tokens, { allowPasswordChange: true }), async (req, res) => {
    const auth = authOf(req);
    const user = await db
      .selectFrom('users')
      .leftJoin('customers', 'customers.user_id', 'users.id')
      .select([
        'users.id',
        'users.email',
        'users.full_name',
        'users.role',
        'users.must_change_password',
        'customers.id as customer_id',
      ])
      .where('users.id', '=', auth.userId)
      .executeTakeFirstOrThrow();
    res.json({
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      mustChangePassword: user.must_change_password,
      customerId: user.customer_id,
    });
  });
  return router;
}
