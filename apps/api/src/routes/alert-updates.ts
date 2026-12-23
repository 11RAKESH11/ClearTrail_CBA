import { hasPermission } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { parse } from '../http/validate';
import { reportedByCustomer } from '../monitoring/payment-reports';

const MAX_ITEMS = 20;
const seenSchema = z.strictObject({ position: z.int().min(0) });

/**
 * Tells staff which open alerts are new to them, so their screen can keep itself up to date.
 *
 * Positions in the audit chain decide what is new. They are given out one at a time, in the order
 * things happened, while the clocks of the database and the worker can disagree. An alert stops
 * being new when this person opens it, or has seen it in the list.
 */
export function alertUpdateRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  const staff = [authenticate(db, tokens), requirePermission('monitoring.read')];

  router.get('/updates', ...staff, async (req, res) => {
    const { userId, role } = authOf(req);
    const known = sql<number>`greatest(reader.alerts_seen_position, log.viewed)`;
    const rows = await db
      .selectFrom('alerts')
      .innerJoin('customers', 'customers.id', 'alerts.customer_id')
      .innerJoin('users as holder', 'holder.id', 'customers.user_id')
      .innerJoin('users as reader', (join) => join.on('reader.id', '=', userId))
      .innerJoinLateral(
        (eb) =>
          eb
            .selectFrom('audit_log')
            .select(({ fn }) => {
              const last = fn.max('chain_position');
              return [
                last
                  .filterWhere('action', 'in', ['alert.created', 'alert.evidence_attached'])
                  .as('updated'),
                last.filterWhere('action', '=', 'alert.created').as('created'),
                last
                  .filterWhere('action', '=', 'alert.viewed')
                  .filterWhere('actor_id', '=', userId)
                  .as('viewed'),
              ];
            })
            .where('resource_type', '=', 'alert')
            .where('resource_id', '=', sql<string>`alerts.id::text`)
            .as('log'),
        (join) => join.onTrue(),
      )
      .select([
        'alerts.id',
        'holder.full_name as customerName',
        'alerts.level',
        'alerts.rule_codes as ruleCodes',
        'alerts.last_activity_at as lastActivityAt',
        'alerts.version',
        'log.updated as position',
      ])
      .select(reportedByCustomer.as('reported'))
      .select((eb) => [
        eb('log.updated', '>', known).as('unseen'),
        eb('log.created', '>', known).as('isNew'),
        eb.fn.countAll<number>().filterWhere('log.updated', '>', known).over().as('total'),
      ])
      .where('alerts.status', '!=', 'CLOSED')
      .where('log.updated', 'is not', null)
      // Supervisors hand out alerts, so they hear about all of them. Investigators hear about
      // their own and those nobody has claimed.
      .$if(!hasPermission(role, 'alerts.assign.any'), (query) =>
        query.where((eb) =>
          eb.or([eb('alerts.assignee_id', 'is', null), eb('alerts.assignee_id', '=', userId)]),
        ),
      )
      // Unseen alerts get their place in the list first, so that it agrees with the count.
      .orderBy('unseen', 'desc')
      .orderBy('log.updated', 'desc')
      .limit(MAX_ITEMS)
      .execute();
    res.json({
      unseen: rows[0]?.total ?? 0,
      items: rows
        .map(({ total: _, ...item }) => item)
        .sort((a, b) => Number(b.position) - Number(a.position)),
    });
  });

  /** Remembers how far this person has read. It never goes back, or past what has happened. */
  router.post('/updates/seen', ...staff, async (req, res) => {
    const { position } = parse(seenSchema, req.body);
    await db
      .updateTable('users')
      .set({
        alerts_seen_position: sql<number>`greatest(
          alerts_seen_position,
          least(${position}, (select coalesce(max(chain_position), 0) from audit_log))
        )`,
      })
      .where('id', '=', authOf(req).userId)
      .execute();
    res.status(204).end();
  });

  return router;
}
