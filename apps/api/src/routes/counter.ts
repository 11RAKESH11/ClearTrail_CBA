import { maskAccountNumber } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';

const LATEST = 6;

/** The cash that the signed-in teller took in and paid out, for their start page. */
export function counterRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  router.get('/', authenticate(db, tokens), requirePermission('cash.post'), async (req, res) => {
    const own = db
      .selectFrom('transactions as entry')
      .where('entry.initiated_by', '=', authOf(req).userId);
    const [today, latest] = await Promise.all([
      own
        .where('entry.posted_at', '>=', sql<Date>`date_trunc('day', now(), 'Asia/Kolkata')`)
        .select([
          sql<number>`coalesce(sum(amount_paise) filter (where type = 'DEPOSIT'), 0)::bigint`.as(
            'inPaise',
          ),
          sql<number>`coalesce(sum(amount_paise) filter (where type = 'WITHDRAWAL'), 0)::bigint`.as(
            'outPaise',
          ),
          sql<number>`count(*)`.as('entries'),
        ])
        .executeTakeFirstOrThrow(),
      own
        // The other side of a cash entry is the counter itself.
        .innerJoin('accounts', (join) =>
          join.on(
            'accounts.id',
            '=',
            sql<string>`case entry.type when 'DEPOSIT' then entry.target_account_id
              else entry.source_account_id end`,
          ),
        )
        .innerJoin('customers', 'customers.id', 'accounts.customer_id')
        .innerJoin('users', 'users.id', 'customers.user_id')
        .select([
          'entry.id',
          'entry.type',
          'entry.amount_paise as amountPaise',
          'entry.posted_at as postedAt',
          'users.full_name as customerName',
          'accounts.number',
        ])
        .orderBy('entry.posted_at', 'desc')
        .orderBy('entry.id', 'desc')
        .limit(LATEST)
        .execute(),
    ]);
    res.json({
      today,
      latest: latest.map(({ number, ...entry }) => ({
        ...entry,
        accountNumber: maskAccountNumber(number),
      })),
    });
  });
  return router;
}
