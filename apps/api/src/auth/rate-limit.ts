import type { RequestHandler } from 'express';
import { AppError } from '../http/errors';

/** In-memory sliding-window limiter. Counts reset on restart and apply per API instance. */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns the seconds to wait if the limit is exceeded, otherwise 0. */
  hit(key: string, now = Date.now()): number {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return Math.ceil((recent[0]! + this.windowMs - now) / 1000);
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.prune(now);
    return 0;
  }

  private prune(now: number) {
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key);
    }
  }
}

export function limitByIp(limiter: SlidingWindowLimiter): RequestHandler {
  return (req, res, next) => {
    const wait = limiter.hit(req.ip ?? 'unknown');
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
    }
    next();
  };
}
