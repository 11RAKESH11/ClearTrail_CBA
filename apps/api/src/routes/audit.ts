import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf } from '../http/validate';

const date = z.iso.date();
const querySchema = z.strictObject({
  actor: z.string().uuid().optional(),
  action: z.string().trim().min(1).max(100).optional(),
  resource: z.string().trim().min(1).max(100).optional(),
  from: date.optional(),
  to: date.optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  order: z.enum(['asc', 'desc']).default('desc'),
});

const verifySchema = z.strictObject({
  expectedHeadHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

export function auditRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  const authenticated = authenticate(db, tokens);
  const permitted = requirePermission('audit.read');
  router.get('/audit-events', authenticated, permitted, async (req, res) => {
    const { actor, action, resource, from, to, page, pageSize, order } = parse(
      querySchema,
      req.query,
    );
    if (from && to && from > to)
      throw new AppError(400, 'VALIDATION', 'Use an ordered date range.');
    let query = db.selectFrom('audit_log');
    if (actor) query = query.where('actor_id', '=', actor);
    if (action) query = query.where('action', '=', action);
    if (resource)
      query = query.where((eb) =>
        eb.or([eb('resource_type', '=', resource), eb('resource_id', '=', resource)]),
      );
    if (from) query = query.where('created_at', '>=', new Date(`${from}T00:00:00+05:30`));
    if (to)
      query = query.where(
        'created_at',
        '<',
        new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000),
      );
    const [items, count] = await Promise.all([
      query
        .select([
          'seq',
          'created_at as createdAt',
          'actor_id as actorId',
          'action',
          'resource_type as resourceType',
          'resource_id as resourceId',
          'metadata',
          'request_id as requestId',
        ])
        .orderBy('chain_position', order)
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      query.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    res.json({ items, total: count.total });
  });

  router.post('/audit/verify', authenticated, permitted, async (req, res) => {
    const { expectedHeadHash } = parse(verifySchema, req.body ?? {});
    const result = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const broken = await sql<{ seq: number }>`
        with links as (
          select seq, entry_hash, previous_hash, chain_position, audit_entry_hash(audit_log) as recomputed,
            lag(entry_hash, 1, repeat('0', 64)) over (order by chain_position) as preceding,
            row_number() over (order by chain_position) as position
          from audit_log
        )
        select seq from links
        where entry_hash <> recomputed or previous_hash <> preceding or chain_position <> position
        order by chain_position limit 1
      `.execute(trx);
        const head = await trx
          .selectFrom('audit_log')
          .select(['seq', 'chain_position as position', 'entry_hash as hash'])
          .orderBy('chain_position', 'desc')
          .executeTakeFirst();
        const checkpointMissing = Boolean(
          expectedHeadHash &&
          !(await trx
            .selectFrom('audit_log')
            .select('seq')
            .where('entry_hash', '=', expectedHeadHash)
            .executeTakeFirst()),
        );
        const firstBadSeq = broken.rows[0]?.seq ?? null;
        return {
          valid: firstBadSeq === null && !checkpointMissing,
          firstBadSeq,
          checkpointMissing,
          head: head ?? null,
        };
      });
    await writeAudit(db, {
      actorId: authOf(req).userId,
      action: result.valid ? 'audit.verified' : 'audit.verification_failed',
      resourceType: 'audit_log',
      requestId: requestIdOf(req),
      metadata: { firstBadSeq: result.firstBadSeq, checkpointMissing: result.checkpointMissing },
    });
    if (!result.valid)
      req.log.warn({ firstBadSeq: result.firstBadSeq }, 'Audit chain verification failed');
    res.json(result);
  });
  return router;
}
