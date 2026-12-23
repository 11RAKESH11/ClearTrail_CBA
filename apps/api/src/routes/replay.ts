import {
  CUSTOMER_RISK_RATINGS,
  RISK_LEVELS,
  RULE_CODES,
  evaluateTransaction,
  type MonitoringTransaction,
  type TransactionEvaluation,
} from '@cleartrail/core';
import { Router } from 'express';
import type { Selectable } from 'kysely';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db, EvaluationResultsTable, EvaluationsTable, Executor } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { loadCustomerHistory } from '../monitoring/tasks';
import { loadRuleNetworkHistory } from '../monitoring/network';

const filterSchema = z.strictObject({ evaluationId: z.uuid().optional() });
const ruleSetSchema = z.array(
  z.object({
    code: z.enum(RULE_CODES),
    versionId: z.uuid(),
    version: z.int().positive(),
    params: z.record(z.string(), z.number()),
    points: z.int().min(0).max(100),
    floor: z.enum(RISK_LEVELS).nullable(),
    policy: z.enum(['ALWAYS', 'BY_SCORE']),
    enabled: z.boolean(),
  }),
);
const riskSchema = z.object({
  risk: z.enum(CUSTOMER_RISK_RATINGS),
  declaredMonthlyTurnoverPaise: z.int().nonnegative().nullable(),
  accountOpenedAtMs: z.int(),
});

interface ReplayDifference {
  evaluationId: string;
  field: string;
  stored: unknown;
  replayed: unknown;
}

function compareReplay(
  stored: Selectable<EvaluationsTable>,
  storedResults: Selectable<EvaluationResultsTable>[],
  replayed: TransactionEvaluation,
): ReplayDifference[] {
  const differences: ReplayDifference[] = [];
  function compare(field: string, storedValue: unknown, replayedValue: unknown) {
    if (!isDeepStrictEqual(storedValue, replayedValue)) {
      differences.push({
        evaluationId: stored.id,
        field,
        stored: storedValue,
        replayed: replayedValue,
      });
    }
  }

  compare('rawPoints', stored.raw_points, replayed.rawPoints);
  compare('contextPoints', stored.context_points, replayed.contextPoints);
  compare('score', stored.score, replayed.score);
  compare('level', stored.level, replayed.level);
  compare('floor', stored.floor, replayed.floor);
  compare('alertRequired', stored.alert_required, replayed.alertRequired);

  const byCode = new Map(replayed.results.map((result) => [result.code as string, result]));
  for (const result of storedResults) {
    const candidate = byCode.get(result.code);
    const snapshot = {
      code: result.code,
      versionId: result.rule_version_id,
      version: result.version,
      matched: result.matched,
      observed: result.observed,
      threshold: result.threshold,
      contributingTxnIds: result.contributing_txn_ids,
      points: result.points,
      floor: result.floor,
      policy: result.policy,
    };
    compare(`rules.${result.code}`, snapshot, candidate ?? null);
    byCode.delete(result.code);
  }
  for (const [code, candidate] of byCode) compare(`rules.${code}`, null, candidate);
  return differences;
}

async function replayEvaluation(
  db: Executor,
  evaluation: Selectable<EvaluationsTable>,
  storedResults: Selectable<EvaluationResultsTable>[],
  triggeringTransaction: MonitoringTransaction | undefined,
  history: readonly MonitoringTransaction[],
): Promise<ReplayDifference[]> {
  try {
    if (
      !triggeringTransaction ||
      triggeringTransaction.id !== evaluation.transaction_id ||
      triggeringTransaction.sequence !== evaluation.customer_seq
    ) {
      throw new Error('Triggering transaction unavailable.');
    }
    const rules = ruleSetSchema.parse(evaluation.rule_set);
    const risk = riskSchema.parse(evaluation.risk_context);
    const network = await loadRuleNetworkHistory(db, triggeringTransaction, rules);
    const rerun = evaluateTransaction(triggeringTransaction, risk, rules, history, network);
    return compareReplay(evaluation, storedResults, rerun);
  } catch {
    return [
      {
        evaluationId: evaluation.id,
        field: 'evaluation',
        stored: 'AVAILABLE',
        replayed: 'UNAVAILABLE',
      },
    ];
  }
}

export function replayRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.get(
    '/:id/replay',
    authenticate(db, tokens),
    requirePermission('monitoring.read'),
    async (req, res) => {
      const alertId = uuidParam(req.params.id);
      const { userId } = authOf(req);
      const { evaluationId } = parse(filterSchema, req.query);
      const replay = await db
        .transaction()
        .setIsolationLevel('repeatable read')
        .setAccessMode('read only')
        .execute(async (trx) => {
          const alert = await trx
            .selectFrom('alerts')
            .select('customer_id')
            .where('id', '=', alertId)
            .executeTakeFirst();
          if (!alert) throw new AppError(404, 'NOT_FOUND', 'Alert not found.');
          let base = trx
            .selectFrom('alert_evidence as alert_evaluations')
            .innerJoin('evaluations', 'evaluations.id', 'alert_evaluations.evaluation_id')
            .where('alert_evaluations.alert_id', '=', alertId);
          if (evaluationId) base = base.where('evaluations.id', '=', evaluationId);
          const evaluations = await base
            .selectAll('evaluations')
            .orderBy('evaluations.customer_seq', 'desc')
            .orderBy('evaluations.id')
            .execute();
          const latest = evaluations[0];
          if (!latest) throw new AppError(404, 'NOT_FOUND', 'Evaluation not found.');

          const history = await loadCustomerHistory(trx, alert.customer_id, latest.customer_seq);
          const transactions = new Map(history.map((transaction) => [transaction.id, transaction]));
          const storedResults = await trx
            .selectFrom('evaluation_results')
            .selectAll()
            .where(
              'evaluation_id',
              'in',
              evaluations.map((evaluation) => evaluation.id),
            )
            .orderBy('code')
            .execute();
          const resultsByEvaluation = new Map<string, Selectable<EvaluationResultsTable>[]>();
          for (const result of storedResults) {
            const results = resultsByEvaluation.get(result.evaluation_id) ?? [];
            results.push(result);
            resultsByEvaluation.set(result.evaluation_id, results);
          }
          const differences: ReplayDifference[] = [];
          const summary: { evaluationId: string; transactionId: string; match: boolean }[] = [];
          for (const evaluation of evaluations) {
            const current = await replayEvaluation(
              trx,
              evaluation,
              resultsByEvaluation.get(evaluation.id) ?? [],
              transactions.get(evaluation.transaction_id),
              history,
            );
            differences.push(...current);
            summary.push({
              evaluationId: evaluation.id,
              transactionId: evaluation.transaction_id,
              match: current.length === 0,
            });
          }
          return { match: differences.length === 0, differences, evaluations: summary };
        });
      if (!replay.match) {
        await writeAudit(db, {
          actorId: userId,
          action: 'evaluation.replay_mismatch',
          resourceType: 'alert',
          resourceId: alertId,
          metadata: { differenceCount: replay.differences.length, evaluationId },
          requestId: requestIdOf(req),
        });
      }
      res.json(replay);
    },
  );
  return router;
}
