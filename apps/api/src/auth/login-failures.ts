import type { Response } from 'express';
import { AppError } from '../http/errors';

const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

export interface LoginFailureState {
  failed_count: number;
  failed_window_started_at: Date | null;
  locked_until: Date | null;
}

/** Counts a wrong password or a wrong code. The fifth within 15 minutes locks for 15 minutes. */
export function recordFailure(state: LoginFailureState | undefined, now: Date) {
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

/** Tells somebody whose account is locked how long to wait. */
export function refuseLocked(res: Response, until: Date, now: Date): never {
  res.setHeader('Retry-After', String(Math.ceil((until.getTime() - now.getTime()) / 1000)));
  throw new AppError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.');
}
