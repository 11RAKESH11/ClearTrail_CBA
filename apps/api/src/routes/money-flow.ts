import { Router } from 'express';
import { sql } from 'kysely';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';

const MONTHS = 6;
const PERIOD_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

type Side = 'source_account_id' | 'target_account_id';

/** The last calendar days in India as YYYY-MM-DD. Today is the last one. */
function lastDays(count: number, now: number) {
  return Array.from({ length: count }, (_, index) =>
    new Date(now + IST_OFFSET_MS - (count - 1 - index) * DAY_MS).toISOString().slice(0, 10),
  );
}

/** The last calendar months in India as YYYY-MM. This month is the last one. */
function lastMonths(count: number, now: number) {
  const today = new Date(now + IST_OFFSET_MS);
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (count - 1 - index)))
      .toISOString()
      .slice(0, 7),
  );
}

/** What came into and left all accounts of the signed-in customer, for the start page. */
export function moneyFlowRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();

  router.get(
    '/money-flow',
    authenticate(db, tokens),
    requirePermission('banking.own'),
    async (req, res) => {
      const now = Date.now();
      const months = lastMonths(MONTHS, now);
      const days = lastDays(2 * PERIOD_DAYS, now);
      const since = new Date(`${months[0]}-01T00:00:00+05:30`);
      const ownAccounts = db
        .selectFrom('accounts')
        .innerJoin('customers', 'customers.id', 'accounts.customer_id')
        .select('accounts.id')
        .where('customers.user_id', '=', authOf(req).userId);

      // Money moved between the customer's own accounts is neither income nor spending.
      const sums = (own: Side, other: Side) =>
        db
          .selectFrom('transactions')
          .select([
            sql<string>`to_char(posted_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`.as('day'),
            sql<string>`case when type = 'WITHDRAWAL' then 'CASH'
              else coalesce(purpose_code, 'OTHER') end`.as('purpose'),
            sql<number>`sum(amount_paise)::bigint`.as('amountPaise'),
          ])
          .where(own, 'in', ownAccounts)
          .where(other, 'not in', ownAccounts)
          .where('posted_at', '>=', since)
          .groupBy(['day', 'purpose'])
          .execute();
      const [incoming, outgoing] = await Promise.all([
        sums('target_account_id', 'source_account_id'),
        sums('source_account_id', 'target_account_id'),
      ]);

      // A period is the start of a date: one day, or one month.
      const total = (rows: typeof incoming, period: string) =>
        rows.reduce((sum, row) => (row.day.startsWith(period) ? sum + row.amountPaise : sum), 0);
      const flow = (period: string) => ({
        inPaise: total(incoming, period),
        outPaise: total(outgoing, period),
      });
      const spending = new Map<string, number>();
      for (const { day, purpose, amountPaise } of outgoing) {
        if (days.indexOf(day) < PERIOD_DAYS) continue;
        spending.set(purpose, (spending.get(purpose) ?? 0) + amountPaise);
      }

      res.json({
        months: months.map((month) => ({ month, ...flow(month) })),
        days: days.map((day) => ({ day, ...flow(day) })),
        spending: [...spending]
          .map(([purpose, amountPaise]) => ({ purpose, amountPaise }))
          .sort((a, b) => b.amountPaise - a.amountPaise || a.purpose.localeCompare(b.purpose)),
      });
    },
  );
  return router;
}
