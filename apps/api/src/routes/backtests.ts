import { type RuleCode } from '@cleartrail/core';
import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import {
  countBacktestTransactions,
  MAX_BACKTEST_DAYS,
  MAX_BACKTEST_TRANSACTIONS,
} from '../monitoring/backtests';
import { loadActiveRules } from '../monitoring/rules';

const day = 86_400_000;
const schema = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  versionIds: z.array(z.uuid()).min(1).max(9),
});
const paging = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const summaryFields = [
  'id',
  'status',
  'from_at as from',
  'through_at as through',
  'created_at as createdAt',
  'finished_at as finishedAt',
  'summary',
  'error',
] as const;

export function backtestRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('backtests.run'));
  router.get('/', async (req, res) => {
    const { page } = parse(paging, req.query);
    const items = await db
      .selectFrom('backtest_runs')
      .select(summaryFields)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .offset((page - 1) * 25)
      .limit(26)
      .execute();
    res.json({ items: items.slice(0, 25), hasMore: items.length > 25 });
  });
  router.get('/:id', async (req, res) => {
    const id = uuidParam(req.params.id);
    const { page } = parse(paging, req.query);
    const run = await db
      .selectFrom('backtest_runs')
      .select(summaryFields)
      .where('id', '=', id)
      .executeTakeFirst();
    if (!run) throw new AppError(404, 'NOT_FOUND', 'Backtest not found.');
    const hits = await db
      .selectFrom('backtest_hits')
      .select([
        'transaction_id as transactionId',
        'customer_id as customerId',
        'difference',
        'baseline_score as baselineScore',
        'candidate_score as candidateScore',
      ])
      .where('run_id', '=', id)
      .orderBy('difference')
      .orderBy('transaction_id')
      .orderBy('customer_id')
      .offset((page - 1) * 25)
      .limit(26)
      .execute();
    res.json({ ...run, hits: hits.slice(0, 25), hasMore: hits.length > 25 });
  });
  router.post('/', async (req, res) => {
    const { from, to, versionIds } = parse(schema, req.body);
    const fromAt = new Date(`${from}T00:00:00+05:30`);
    const throughAt = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + day);
    if (fromAt >= throughAt || throughAt.getTime() - fromAt.getTime() > MAX_BACKTEST_DAYS * day) {
      throw new AppError(422, 'LIMIT', 'Choose an ordered range of at most 90 days.');
    }
    const userId = authOf(req).userId;
    const result = await db.transaction().execute(async (trx) => {
      if ((await countBacktestTransactions(trx, fromAt, throughAt)) > MAX_BACKTEST_TRANSACTIONS) {
        throw new AppError(422, 'LIMIT', 'The period contains more than 100,000 transactions.');
      }
      const baseline = await loadActiveRules(trx);
      const drafts = await trx
        .selectFrom('aml_rule_versions as version')
        .innerJoin('aml_rules as rule', 'rule.id', 'version.rule_id')
        .select([
          'rule.code',
          'version.id as versionId',
          'version.version',
          'version.params',
          'version.points',
          'version.floor',
          'version.policy',
          'version.enabled',
        ])
        .where('version.id', 'in', versionIds)
        .where('version.status', 'in', ['DRAFT', 'PENDING_APPROVAL'])
        .execute();
      if (
        drafts.length !== versionIds.length ||
        new Set(drafts.map((draft) => draft.code)).size !== drafts.length
      ) {
        throw new AppError(
          422,
          'INVALID_VERSIONS',
          'Choose one draft or pending version per rule.',
        );
      }
      const overrides = new Map(
        drafts.map((draft) => [draft.code, { ...draft, code: draft.code as RuleCode }]),
      );
      const candidate = baseline.map((rule) => overrides.get(rule.code) ?? rule);
      const run = await trx
        .insertInto('backtest_runs')
        .values({
          created_by: userId,
          from_at: fromAt,
          through_at: throughAt,
          baseline: JSON.stringify(baseline),
          candidate: JSON.stringify(candidate),
        })
        .returning(['id', 'status'])
        .executeTakeFirstOrThrow();
      await writeAudit(trx, {
        actorId: userId,
        action: 'backtest.queued',
        resourceType: 'backtest_run',
        resourceId: run.id,
        requestId: requestIdOf(req),
        metadata: { versionIds },
      });
      return run;
    });
    res.status(202).json(result);
  });
  return router;
}

export function coverageRoutes(db: Db, tokens: TokenService) {
  const router = Router();
  router.get(
    '/coverage',
    authenticate(db, tokens),
    requirePermission('backtests.run'),
    async (_req, res) => {
      const run = await db
        .selectFrom('coverage_runs')
        .select(['scorecard', 'generator_version as generatorVersion', 'created_at as createdAt'])
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .executeTakeFirst();
      res.json({ run: run ?? null });
    },
  );
  return router;
}
