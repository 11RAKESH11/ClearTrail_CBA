import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';

const dayMs = 86_400_000;
const healthFilters = z.strictObject({
  failedPage: z.coerce.number().int().min(1).max(1_000_000).default(1),
  failedPageSize: z.coerce.number().int().min(1).max(100).default(100),
});

export function systemRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  const signIn = authenticate(db, tokens);

  router.get(
    '/health',
    (req, res, next) => {
      if (req.headers.authorization) {
        return signIn(req, res, next);
      }
      next();
    },
    async (req, res) => {
      let database: 'up' | 'down' = 'up';
      try {
        await sql`select 1`.execute(db);
      } catch {
        database = 'down';
      }
      if (database === 'down' || req.auth?.role !== 'ADMIN') {
        res
          .status(database === 'up' ? 200 : 503)
          .json({ status: database === 'up' ? 'ok' : 'degraded' });
        return;
      }
      const { failedPage, failedPageSize } = parse(healthFilters, req.query);
      const now = new Date();
      const details = await db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (trx) => {
          const counts = await trx
            .selectFrom('outbox_tasks')
            .where('status', 'in', ['PENDING', 'FAILED'])
            .select([
              sql<number>`count(*) filter (where status = 'PENDING')`.as('queueDepth'),
              sql<Date | null>`min(created_at) filter (where status = 'PENDING')`.as(
                'oldestPendingAt',
              ),
              sql<number>`count(*) filter (where status = 'FAILED')`.as('failedTotal'),
            ])
            .executeTakeFirstOrThrow();
          const failed = await trx
            .selectFrom('outbox_tasks')
            .where('status', '=', 'FAILED')
            .select(['id', 'attempts', 'last_error as errorClass', 'created_at as createdAt'])
            .orderBy('created_at', 'desc')
            .orderBy('id')
            .limit(failedPageSize)
            .offset((failedPage - 1) * failedPageSize)
            .execute();
          const lag = await trx
            .selectFrom('evaluations')
            .innerJoin('transactions', 'transactions.id', 'evaluations.transaction_id')
            .where('evaluations.created_at', '>=', new Date(now.getTime() - dayMs))
            .where('evaluations.created_at', '<=', now)
            .select(
              sql<number | null>`percentile_cont(0.95) within group (
            order by extract(epoch from (evaluations.created_at - transactions.posted_at))
          )`.as('evaluationLagP95Seconds'),
            )
            .executeTakeFirstOrThrow();
          const oldestPendingAgeSeconds =
            counts.oldestPendingAt === null
              ? null
              : Math.max(0, (now.getTime() - counts.oldestPendingAt.getTime()) / 1000);
          return { ...counts, ...lag, oldestPendingAgeSeconds, failed };
        });
      res.json({ status: 'ok', database, ...details });
    },
  );

  router.post('/tasks/:id/retry', signIn, requirePermission('system.health'), async (req, res) => {
    const id = uuidParam(req.params.id);
    await db.transaction().execute(async (trx) => {
      const task = await trx
        .updateTable('outbox_tasks')
        .set({ status: 'PENDING', attempts: 0, last_error: null, next_attempt_at: new Date() })
        .where('id', '=', id)
        .where('status', '=', 'FAILED')
        .returning('id')
        .executeTakeFirst();
      if (!task) {
        throw new AppError(409, 'TASK_NOT_FAILED', 'Only failed evaluation tasks can be retried.');
      }
      await writeAudit(trx, {
        actorId: authOf(req).userId,
        action: 'evaluation.retry_requested',
        resourceType: 'outbox_task',
        resourceId: id,
        requestId: requestIdOf(req),
      });
    });
    res.status(202).json({ id, status: 'PENDING' });
  });
  return router;
}
