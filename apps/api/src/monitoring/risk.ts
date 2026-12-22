import { calculateCustomerRisk, CUSTOMER_RISK_RATINGS } from '@cleartrail/core';
import { sql } from 'kysely';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import type { DbTransaction, Executor } from '../db/database';
import { AppError } from '../http/errors';

export async function lockCustomerRisk(db: Executor, customerId: string) {
  if (!db.isTransaction) throw new Error('Customer risk lock requires a transaction');
  await sql`select pg_advisory_xact_lock(hashtextextended(${customerId}, 8513))`.execute(db);
}

async function riskInputs(db: Executor, customerId: string, asOf: Date) {
  const customer = await db
    .selectFrom('customers')
    .select(['occupation_code', 'declared_monthly_turnover_paise', 'created_at'])
    .select((eb) =>
      eb
        .selectFrom('accounts')
        .select((accounts) => accounts.fn.min<Date>('created_at').as('first_account_at'))
        .whereRef('accounts.customer_id', '=', 'customers.id')
        .as('first_account_at'),
    )
    .select((eb) =>
      eb
        .selectFrom('cases')
        .select((cases) => cases.fn.max<Date>('closed_at').as('last_suspicious_case_at'))
        .whereRef('cases.customer_id', '=', 'customers.id')
        .where('cases.outcome', '=', 'SUSPICIOUS_SIMULATED')
        .where('cases.closed_at', '<=', asOf)
        .as('last_suspicious_case_at'),
    )
    .where('id', '=', customerId)
    .executeTakeFirstOrThrow();
  return {
    occupationCode: customer.occupation_code,
    declaredMonthlyTurnoverPaise: customer.declared_monthly_turnover_paise,
    accountOpenedAtMs: (customer.first_account_at ?? customer.created_at).getTime(),
    asOfMs: asOf.getTime(),
    latestSuspiciousCaseAtMs: customer.last_suspicious_case_at?.getTime() ?? null,
  };
}

async function refreshRisk(db: Executor, customerId: string, asOf: Date) {
  await lockCustomerRisk(db, customerId);
  const inputs = await riskInputs(db, customerId, asOf);
  const prior = await db
    .selectFrom('customer_risk_history')
    .select(['rating', 'factors', 'source'])
    .where('customer_id', '=', customerId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();

  if (prior?.source === 'OVERRIDE') {
    return { ...inputs, risk: prior.rating, factors: prior.factors, source: 'OVERRIDE' as const };
  }
  const { rating, factors } = calculateCustomerRisk(inputs);
  if (!prior || prior.rating !== rating || !isDeepStrictEqual(prior.factors, factors)) {
    await db
      .insertInto('customer_risk_history')
      .values({
        customer_id: customerId,
        rating,
        factors: JSON.stringify(factors),
        source: 'COMPUTED',
      })
      .execute();
  }
  return { ...inputs, risk: rating, factors, source: 'COMPUTED' as const };
}

export async function readCustomerRisk(db: Executor, customerId: string, asOf: Date) {
  const inputs = await riskInputs(db, customerId, asOf);
  const override = await db
    .selectFrom('customer_risk_history')
    .select('rating')
    .where('customer_id', '=', customerId)
    .where('source', '=', 'OVERRIDE')
    .where('created_at', '<=', asOf)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  return { ...inputs, risk: override?.rating ?? calculateCustomerRisk(inputs).rating };
}

export function customerRisk(db: Executor, customerId: string, asOf: Date) {
  if (db.isTransaction) return refreshRisk(db, customerId, asOf);
  return db.transaction().execute((trx) => refreshRisk(trx, customerId, asOf));
}

const overridePayload = z.object({
  before: z.enum(CUSTOMER_RISK_RATINGS),
  rating: z.enum(CUSTOMER_RISK_RATINGS),
});

export async function applyRiskOverride(
  trx: DbTransaction,
  {
    customerId,
    payload,
    reason,
    actorId,
    requestId,
  }: {
    customerId: string;
    payload: unknown;
    reason: string;
    actorId: string;
    requestId: string;
  },
) {
  const { before, rating } = overridePayload.parse(payload);
  const current = await customerRisk(trx, customerId, new Date());
  if (current.risk !== before) {
    throw new AppError(
      409,
      'STALE_VERSION',
      'The customer rating changed. Return this request and review the new rating.',
    );
  }
  await trx
    .insertInto('customer_risk_history')
    .values({
      customer_id: customerId,
      rating,
      factors: JSON.stringify(current.factors),
      source: 'OVERRIDE',
      reason,
      actor_id: actorId,
    })
    .execute();
  await writeAudit(trx, {
    actorId,
    action: 'customer.risk_overridden',
    resourceType: 'customer',
    resourceId: customerId,
    requestId,
    metadata: { before, rating },
  });
}
