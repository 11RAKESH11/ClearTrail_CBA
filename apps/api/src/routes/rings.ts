import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { hasAlert, readRing } from '../ml/saved-rings';

const listSchema = z.strictObject({
  status: z.enum(['TO_REVIEW', 'REVIEWED']).optional(),
  customerId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const reviewSchema = z.strictObject({
  outcome: z.enum(['SUSPICIOUS_SIMULATED', 'NOT_SUSPICIOUS', 'INCONCLUSIVE']),
  reason: z.string().trim().min(20).max(2000),
  version: z.int().min(1),
});

/** Rings with their latest review. */
function ringQuery(db: Executor) {
  return db.selectFrom('rings').leftJoinLateral(
    (eb) =>
      eb
        .selectFrom('ring_reviews')
        .innerJoin('users', 'users.id', 'ring_reviews.reviewer_id')
        .select([
          'ring_reviews.outcome',
          'ring_reviews.payment_ids',
          'ring_reviews.created_at as reviewedAt',
          'users.full_name as reviewerName',
        ])
        .whereRef('ring_reviews.ring_id', '=', 'rings.id')
        .orderBy('ring_reviews.created_at', 'desc')
        .orderBy('ring_reviews.id', 'desc')
        .limit(1)
        .as('review'),
    (join) => join.onTrue(),
  );
}

/** A ring needs a review until the latest one covers every payment in it. */
const toReview = sql<boolean>`(rings.merged_into is null and exists (
  select 1 from ring_handovers
  where ring_handovers.ring_id = rings.id
    and not array[received_id, passed_on_id] <@ coalesce(review.payment_ids, '{}')
))`;

const members = sql<{ customerId: string; name: string; hasAlert: boolean }[]>`(
  select json_agg(json_build_object('customerId', ring_members.customer_id,
    'name', users.full_name, 'hasAlert', ${hasAlert('ring_members.customer_id')})
    order by ring_members.position)
  from ring_members
  join customers on customers.id = ring_members.customer_id
  join users on users.id = customers.user_id
  where ring_members.ring_id = rings.id
)`;

export function ringRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('monitoring.read'));

  router.get('/', async (req, res) => {
    const { status, customerId, page, pageSize } = parse(listSchema, req.query);
    let base = ringQuery(db).where('rings.merged_into', 'is', null);
    if (status === 'TO_REVIEW') base = base.where(toReview);
    if (status === 'REVIEWED') {
      base = base.where('review.outcome', 'is not', null).where(({ not }) => not(toReview));
    }
    if (customerId) {
      base = base.where('rings.id', 'in', (eb) =>
        eb.selectFrom('ring_members').select('ring_id').where('customer_id', '=', customerId),
      );
    }
    const [items, { total }, { checkedAt }] = await Promise.all([
      base
        .select([
          'rings.id',
          'rings.strength',
          'rings.payments',
          'rings.moved_paise as movedPaise',
          'rings.started_at as startedAt',
          'rings.ended_at as endedAt',
          'review.outcome',
          'review.reviewerName',
          'review.reviewedAt',
          toReview.as('toReview'),
          members.as('members'),
        ])
        .$if(status === 'REVIEWED', (query) => query.orderBy('review.reviewedAt', 'desc'))
        .orderBy('rings.strength', 'desc')
        .orderBy('rings.id')
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
      db
        .selectFrom('pipeline_runs')
        .select((eb) => eb.fn.max('finished_at').as('checkedAt'))
        .where('status', '=', 'SUCCEEDED')
        .where('finder_version', 'is not', null)
        .executeTakeFirstOrThrow(),
    ]);
    res.json({ items, total, checkedAt });
  });

  router.get('/:id', async (req, res) => {
    const id = uuidParam(req.params.id);
    const detail = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (trx) => {
        const { ring, members, handovers, payments } = await readRing(trx, id);
        const { waiting } = await ringQuery(trx)
          .select(toReview.as('waiting'))
          .where('rings.id', '=', id)
          .executeTakeFirstOrThrow();
        const inRing = trx
          .selectFrom('ring_members')
          .select('customer_id')
          .where('ring_id', '=', id);
        const alerts = await trx
          .selectFrom('alerts')
          .distinctOn('customer_id')
          .select(['id', 'customer_id as customerId', 'level', 'status'])
          .where('customer_id', 'in', inRing)
          .orderBy('customer_id')
          .orderBy('created_at', 'desc')
          .orderBy('id')
          .execute();
        const cases = await trx
          .selectFrom('cases')
          .select([
            'id',
            'number',
            'status',
            'customer_id as customerId',
            'owner_id as ownerId',
            // Pinned as it is now. A ring that has changed since can be pinned again.
            sql<boolean>`exists (
              select 1 from evidence_items
              where case_id = cases.id and source_type = 'RING' and source_id = ${id}
                and (snapshot->'ring'->>'version')::int = ${ring.version}
            )`.as('pinned'),
          ])
          .where('customer_id', 'in', inRing)
          .where('status', '!=', 'CLOSED')
          .orderBy('created_at', 'desc')
          .execute();
        const reviews = await trx
          .selectFrom('ring_reviews')
          .innerJoin('users', 'users.id', 'ring_reviews.reviewer_id')
          .select([
            'ring_reviews.id',
            'ring_reviews.ring_id as ringId',
            'ring_reviews.outcome',
            'ring_reviews.reason',
            'ring_reviews.created_at as createdAt',
            'users.full_name as reviewerName',
          ])
          // Includes reviews of smaller rings that are now part of this one.
          .where('ring_reviews.ring_id', 'in', (eb) =>
            eb
              .selectFrom('rings')
              .select('id')
              .where(({ eb, or }) => or([eb('id', '=', id), eb('merged_into', '=', id)])),
          )
          .orderBy('ring_reviews.created_at', 'desc')
          .orderBy('ring_reviews.id', 'desc')
          .execute();
        return {
          ring: { ...ring, toReview: waiting },
          members: members.map((member) => ({
            ...member,
            latestAlert: alerts.find(({ customerId }) => customerId === member.customerId) ?? null,
            openCases: cases.filter(({ customerId }) => customerId === member.customerId),
          })),
          handovers,
          payments,
          reviews,
        };
      });
    await writeAudit(db, {
      actorId: authOf(req).userId,
      action: 'ring.viewed',
      resourceType: 'ring',
      resourceId: id,
      requestId: requestIdOf(req),
    });
    res.json(detail);
  });

  /** Records what an investigator decided. It changes no customer, alert, case or account. */
  router.post('/:id/reviews', requirePermission('alerts.dispose'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const reviewerId = authOf(req).userId;
    const { outcome, reason, version } = parse(reviewSchema, req.body);
    const review = await db.transaction().execute(async (trx) => {
      // Holds off the finder, so that the review covers exactly the payments that were shown.
      const ring = await trx
        .selectFrom('rings')
        .select(['version', 'merged_into'])
        .where('id', '=', id)
        .forShare()
        .executeTakeFirst();
      if (!ring) throw new AppError(404, 'NOT_FOUND', 'Fraud ring not found.');
      if (ring.version !== version || ring.merged_into) {
        throw new AppError(409, 'STALE_VERSION', 'This ring has changed. Reload and review it.');
      }
      const payments = await trx
        .selectFrom('ring_handovers')
        .select(sql<string>`unnest(array[received_id, passed_on_id])`.as('id'))
        .distinct()
        .where('ring_id', '=', id)
        .execute();
      const saved = await trx
        .insertInto('ring_reviews')
        .values({
          ring_id: id,
          reviewer_id: reviewerId,
          outcome,
          reason,
          payment_ids: payments.map((payment) => payment.id),
        })
        .returning(['id', 'outcome', 'reason', 'created_at as createdAt'])
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: reviewerId,
        action: 'ring.reviewed',
        resourceType: 'ring',
        resourceId: id,
        metadata: { reviewId: saved.id, outcome, version },
        requestId: requestIdOf(req),
      });
      return saved;
    });
    res.status(201).json(review);
  });
  return router;
}
