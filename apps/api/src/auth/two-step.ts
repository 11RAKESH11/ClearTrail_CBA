import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import type { DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { recordFailure, refuseLocked } from './login-failures';
import { hashPassword, verifyPassword } from './passwords';
import type { SecretBox } from './secret-box';
import { stepOf } from './totp';

/** After this many wrong codes in a row, codes from the phone stop working. NIST allows 100. */
const WRONG_CODE_LIMIT = 20;
const RECOVERY_CODES = 10;
/** Without I, L, O and U, which are easily mixed up with 1, 0 and V. */
const RECOVERY_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** What was typed, without spaces and hyphens. O counts as 0, and I and L count as 1. */
const cleanCode = (typed: string) =>
  typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

/** Six digits from the phone, or the 15 letters and digits of a recovery code. */
export const codeSchema = z
  .string()
  .max(40)
  .transform(cleanCode)
  .pipe(
    z
      .string()
      .regex(
        /^(\d{6}|[0-9A-HJKMNP-TV-Z]{15})$/,
        'Enter the 6 digits from your phone, or a recovery code.',
      ),
  );

/** True for staff who have to set up two-step sign-in before they can do anything else. */
export const mustSetUpTwoStep = sql<boolean>`(
  users.role <> 'CUSTOMER'
  and (select staff_two_step from sign_in_policy)
  and not exists (
    select from two_step_sign_in
    where user_id = users.id and confirmed_at is not null
  )
)`;

export function twoStepOf(db: Executor, userId: string) {
  return db
    .selectFrom('two_step_sign_in')
    .selectAll()
    .where('user_id', '=', userId)
    .where('confirmed_at', 'is not', null)
    .executeTakeFirst();
}

/** New recovery codes of 75 random bits each, and the hashes to store instead of them. */
export async function newRecoveryCodes() {
  const codes = Array.from({ length: RECOVERY_CODES }, () =>
    Array.from(randomBytes(15), (byte) => RECOVERY_LETTERS[byte % 32])
      .join('')
      .replace(/(.{5})(.{5})/, '$1-$2-'),
  );
  return { codes, hashes: await Promise.all(codes.map((code) => hashPassword(cleanCode(code)))) };
}

type Kind = 'PHONE' | 'RECOVERY_CODE';
export type RefusedCode =
  | { kind: 'wrong'; code: Kind }
  | { kind: 'used' | 'stopped' | 'signInAgain' }
  | { kind: 'locked'; until: Date };

/**
 * Checks a code from the phone, or a recovery code instead. Each of them works only once. The
 * user's row stays locked until the end, so two requests cannot use the same code.
 */
export async function checkCode(
  trx: DbTransaction,
  box: SecretBox,
  request: { userId: string; code: string; now: Date; requestId: string },
): Promise<{ kind: 'right'; code: Kind } | RefusedCode> {
  const { userId, code, now, requestId } = request;
  const user = await trx
    .selectFrom('users')
    .select(['failed_count', 'failed_window_started_at', 'locked_until'])
    .where('id', '=', userId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const twoStep = await twoStepOf(trx, userId);
  if (!twoStep) return { kind: 'signInAgain' };

  const audit = (action: string, metadata: Record<string, unknown>) =>
    writeAudit(trx, {
      actorId: userId,
      action,
      resourceType: 'user',
      resourceId: userId,
      metadata,
      requestId,
    });
  const change = (values: {
    last_step?: number;
    wrong_codes?: number;
    recovery_hashes?: string[];
  }) => trx.updateTable('two_step_sign_in').set(values).where('user_id', '=', userId).execute();

  if (user.locked_until && user.locked_until > now) {
    await audit('auth.login_blocked', {});
    return { kind: 'locked', until: user.locked_until };
  }

  const kind: Kind = code.length === 6 ? 'PHONE' : 'RECOVERY_CODE';
  if (kind === 'PHONE') {
    const secret = box.open(twoStep.secret, userId);
    if (!secret || twoStep.wrong_codes >= WRONG_CODE_LIMIT) {
      await audit('auth.code_failed', { reason: secret ? 'TOO_MANY_WRONG' : 'SECRET_UNREADABLE' });
      return { kind: 'stopped' };
    }
    const step = stepOf(secret, code, now);
    if (step !== null && step <= twoStep.last_step!) {
      await audit('auth.code_failed', { reason: 'ALREADY_USED' });
      return { kind: 'used' };
    }
    if (step !== null) {
      await change({ last_step: step, wrong_codes: 0 });
      return { kind: 'right', code: kind };
    }
    await change({ wrong_codes: twoStep.wrong_codes + 1 });
  } else {
    for (const hash of twoStep.recovery_hashes) {
      if (!(await verifyPassword(hash, code))) continue;
      const left = twoStep.recovery_hashes.filter((other) => other !== hash);
      await change({ recovery_hashes: left, wrong_codes: 0 });
      return { kind: 'right', code: kind };
    }
  }

  const { count, state } = recordFailure(user, now);
  await trx.updateTable('users').set(state).where('id', '=', userId).execute();
  await audit(state.locked_until ? 'auth.locked_out' : 'auth.code_failed', {
    reason: kind === 'PHONE' ? 'WRONG_CODE' : 'WRONG_RECOVERY_CODE',
    failures: count,
  });
  return { kind: 'wrong', code: kind };
}

export function refuseCode(res: Response, refused: RefusedCode, now: Date): never {
  switch (refused.kind) {
    case 'locked':
      return refuseLocked(res, refused.until, now);
    case 'signInAgain':
      throw new AppError(401, 'SIGN_IN_AGAIN', 'This took too long. Please sign in again.');
    case 'used':
      throw new AppError(
        403,
        'CODE_USED',
        'This code was already used. Wait for the next one on your phone.',
      );
    case 'stopped':
      throw new AppError(
        403,
        'CODES_STOPPED',
        'Codes from your phone do not work any more. Use a recovery code, or ask the bank for help.',
      );
    case 'wrong':
      throw new AppError(
        403,
        'WRONG_CODE',
        refused.code === 'PHONE'
          ? 'This code is not correct. Use the newest one, and check that your phone sets its time automatically.'
          : 'This recovery code is not correct, or it was already used.',
      );
  }
}

/** Ends the other sign-ins of a user, or all of them. */
export async function endSignIns(trx: DbTransaction, userId: string, now: Date, keep?: string) {
  let sessions = trx
    .updateTable('sessions')
    .set({ revoked_at: now, revoke_reason: 'TWO_STEP' })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null);
  if (keep) sessions = sessions.where('family_id', '!=', keep);
  await sessions.execute();
}
