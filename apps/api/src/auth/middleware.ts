import { hasPermission, type Permission, type Role } from '@cleartrail/core';
import type { RequestHandler } from 'express';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import type { TokenService } from './tokens';
import { mustSetUpTwoStep } from './two-step';

export interface AuthContext {
  userId: string;
  role: Role;
  familyId: string;
  mustChangePassword: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');

/**
 * Verifies the bearer token, then checks in the database that the user is active and the
 * sign-in has not been revoked, so logout and disabling take effect immediately.
 * The role is read from the database, not from the token.
 */
export function authenticate(
  db: Db,
  tokens: TokenService,
  options: { allowPasswordChange?: boolean; allowTwoStepSetUp?: boolean } = {},
): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthenticated();
    const claims = await tokens.verifyAccess(header.slice(7));
    if (!claims) throw unauthenticated();

    const row = await db
      .selectFrom('users')
      .select(['users.id', 'users.role', 'users.status', 'users.must_change_password'])
      .select(mustSetUpTwoStep.as('must_set_up_two_step'))
      .where('users.id', '=', claims.userId)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('sessions')
            .select('sessions.id')
            .whereRef('sessions.user_id', '=', 'users.id')
            .where('sessions.family_id', '=', claims.familyId)
            .where('sessions.revoked_at', 'is', null)
            .where('sessions.expires_at', '>', new Date()),
        ),
      )
      .executeTakeFirst();
    if (!row || row.status !== 'ACTIVE') throw unauthenticated();

    req.auth = {
      userId: row.id,
      role: row.role,
      familyId: claims.familyId,
      mustChangePassword: row.must_change_password,
    };
    if (row.must_change_password && !options.allowPasswordChange) {
      throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your password to continue.');
    }
    if (row.must_set_up_two_step && !options.allowTwoStepSetUp) {
      throw new AppError(403, 'TWO_STEP_REQUIRED', 'Set up two-step sign-in to continue.');
    }
    next();
  };
}

export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw unauthenticated();
    if (!hasPermission(req.auth.role, permission)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.');
    }
    next();
  };
}

/** Returns the authenticated context; use only after authenticate(). */
export function authOf(req: Express.Request): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}
