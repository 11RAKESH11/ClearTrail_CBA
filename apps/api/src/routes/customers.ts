import {
  CUSTOMER_RISK_RATINGS,
  hasPermission,
  maskAccountNumber,
  OCCUPATION_CODES,
} from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { customerRisk } from '../monitoring/risk';

const querySchema = z.strictObject({
  q: z.string().trim().min(2).max(100).optional(),
  risk: z.enum(CUSTOMER_RISK_RATINGS).optional(),
  page: z.coerce
    .number()
    .int()
    .min(1)
    .max(Math.floor(Number.MAX_SAFE_INTEGER / 100))
    .default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const overrideSchema = z.strictObject({
  rating: z.enum(CUSTOMER_RISK_RATINGS),
  reason: z
    .string()
    .trim()
    .min(10)
    .max(1000)
    .refine((value) => !value.includes('\0')),
});
const declarationSchema = z.strictObject({
  phone: z.string().regex(/^\d{10}$/, 'Enter a 10-digit synthetic phone number.'),
  occupationCode: z.enum(OCCUPATION_CODES),
  declaredMonthlyTurnoverPaise: z.number().int().min(0).max(10_000_000_000_00),
});

export function customerRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens));

  router.get('/', requirePermission('customers.search'), async (req, res) => {
    const auth = authOf(req);
    if ('risk' in req.query && !hasPermission(auth.role, 'monitoring.read')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to filter by customer risk.',
      );
    }
    const { q, risk, page, pageSize } = parse(querySchema, req.query);
    const includeRisk = hasPermission(auth.role, 'monitoring.read');
    let customers = db
      .selectFrom('customers')
      .innerJoin('users', 'users.id', 'customers.user_id')
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('customer_risk_history')
            .select('rating')
            .whereRef('customer_id', '=', 'customers.id')
            .orderBy('created_at', 'desc')
            .orderBy('id', 'desc')
            .limit(1)
            .as('latest_risk'),
        (join) => join.onTrue(),
      );
    if (risk) customers = customers.where('latest_risk.rating', '=', risk);
    if (q) {
      customers = customers.where((eb) =>
        eb.or([
          sql<boolean>`strpos(lower(${eb.ref('users.full_name')}), lower(${q})) > 0`,
          eb.exists(
            eb
              .selectFrom('accounts')
              .select('accounts.id')
              .whereRef('accounts.customer_id', '=', 'customers.id')
              .where('accounts.number', '=', q),
          ),
        ]),
      );
    }
    const [items, { total }] = await Promise.all([
      customers
        .select(['customers.id', 'users.full_name as fullName', 'latest_risk.rating as risk'])
        .orderBy('users.full_name')
        .orderBy('customers.id')
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      customers.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    const accountNumbers = new Map<string, string[]>();
    if (items.length > 0) {
      const accounts = await db
        .selectFrom('accounts')
        .select(['customer_id', 'number'])
        .where(
          'customer_id',
          'in',
          items.map(({ id }) => id),
        )
        .orderBy('number')
        .execute();
      for (const { customer_id, number } of accounts) {
        if (customer_id === null) continue;
        const masked = maskAccountNumber(number);
        const numbers = accountNumbers.get(customer_id);
        if (numbers) numbers.push(masked);
        else accountNumbers.set(customer_id, [masked]);
      }
    }

    if (auth.role === 'INVESTIGATOR') {
      await writeAudit(db, {
        actorId: auth.userId,
        action: 'customer.searched',
        resourceType: 'customer',
        requestId: requestIdOf(req),
      });
    }
    res.json({
      items: items.map(({ risk: rating, ...customer }) => ({
        ...customer,
        ...(includeRisk ? { risk: rating } : {}),
        accountNumbers: accountNumbers.get(customer.id) ?? [],
      })),
      total,
    });
  });

  router.get('/:id', async (req, res) => {
    const auth = authOf(req);
    const own = hasPermission(auth.role, 'banking.own');
    if (!own && !hasPermission(auth.role, 'customers.search')) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view customers.');
    }
    const id = uuidParam(req.params.id);
    let query = db
      .selectFrom('customers')
      .innerJoin('users', 'users.id', 'customers.user_id')
      .select([
        'customers.id',
        'users.full_name as fullName',
        'users.email',
        'customers.phone',
        'customers.occupation_code as occupationCode',
        'customers.declared_monthly_turnover_paise as declaredMonthlyTurnoverPaise',
        'customers.kyc_status as kycStatus',
      ])
      .where('customers.id', '=', id);
    if (own) query = query.where('customers.user_id', '=', auth.userId);
    const customer = await query.executeTakeFirst();
    if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
    const accounts = await db
      .selectFrom('accounts')
      .select([
        'id',
        'number',
        'type',
        'balance_paise as balancePaise',
        'restriction',
        'closed_at as closedAt',
      ])
      .where('customer_id', '=', id)
      .orderBy('number')
      .execute();
    if (auth.role === 'INVESTIGATOR') {
      await writeAudit(db, {
        actorId: auth.userId,
        action: 'customer.viewed',
        resourceType: 'customer',
        resourceId: id,
        requestId: requestIdOf(req),
      });
    }

    if (auth.role === 'TELLER') {
      res.json({
        id: customer.id,
        fullName: customer.fullName,
        accounts: accounts.map((account) => ({
          ...account,
          number: maskAccountNumber(account.number),
        })),
      });
      return;
    }
    const risk = hasPermission(auth.role, 'monitoring.read')
      ? (await customerRisk(db, id, new Date())).risk
      : undefined;
    res.json({ ...customer, accounts, ...(risk ? { risk } : {}) });
  });

  router.get('/:id/risk', requirePermission('monitoring.read'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const customer = await db
      .selectFrom('customers')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
    const { risk: rating, factors, source } = await customerRisk(db, id, new Date());
    const history = await db
      .selectFrom('customer_risk_history')
      .select(['id', 'rating', 'factors', 'source', 'reason', 'created_at as createdAt'])
      .where('customer_id', '=', id)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(100)
      .execute();
    if (authOf(req).role === 'INVESTIGATOR') {
      await writeAudit(db, {
        actorId: authOf(req).userId,
        action: 'customer.risk_viewed',
        resourceType: 'customer',
        resourceId: id,
        requestId: requestIdOf(req),
      });
    }
    res.json({ rating, factors, source, history });
  });

  router.patch('/:id', requirePermission('banking.own'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const { userId } = authOf(req);
    const declaration = parse(declarationSchema, req.body);
    const requestId = requestIdOf(req);
    await db.transaction().execute(async (trx) => {
      const customer = await trx
        .updateTable('customers')
        .set({
          phone: declaration.phone,
          occupation_code: declaration.occupationCode,
          declared_monthly_turnover_paise: declaration.declaredMonthlyTurnoverPaise,
        })
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .returning('id')
        .executeTakeFirst();
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
      await customerRisk(trx, id, new Date());
      await writeAudit(trx, {
        actorId: userId,
        action: 'customer.declaration_updated',
        resourceType: 'customer',
        resourceId: id,
        requestId,
      });
    });
    res.sendStatus(204);
  });

  router.post('/:id/risk-override', requirePermission('alerts.dispose'), async (req, res) => {
    const id = uuidParam(req.params.id);
    const { rating, reason } = parse(overrideSchema, req.body);
    const actorId = authOf(req).userId;
    const requestId = requestIdOf(req);
    const result = await db.transaction().execute(async (trx) => {
      const customer = await trx
        .selectFrom('customers')
        .select('id')
        .where('id', '=', id)
        .forNoKeyUpdate()
        .executeTakeFirst();
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found.');
      const { risk: before } = await customerRisk(trx, id, new Date());
      if (before === rating) throw new AppError(409, 'NO_CHANGE', 'Choose a different rating.');
      const approval = await trx
        .insertInto('approvals')
        .values({
          kind: 'RISK_OVERRIDE',
          resource_id: id,
          requested_by: actorId,
          payload: JSON.stringify({ before, rating }),
          reason,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning(['id', 'status'])
        .executeTakeFirst();
      if (!approval)
        throw new AppError(409, 'ALREADY_PENDING', 'A risk override is already pending.');
      await writeAudit(trx, {
        actorId,
        action: 'customer.risk_override_requested',
        resourceType: 'customer',
        resourceId: id,
        requestId,
        metadata: { approvalId: approval.id, rating },
      });
      return approval;
    });
    res.status(202).json(result);
  });
  return router;
}
