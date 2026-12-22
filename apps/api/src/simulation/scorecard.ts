import { RULE_CODES } from '@cleartrail/core';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Db, Executor } from '../db/database';
import { GENERATOR_VERSION } from './dataset';

const labelledTransactions = {
  typology: z.string().min(1).max(100),
  customerId: z.uuid(),
  transactionIds: z.array(z.uuid()).min(1).max(40),
};
export const datasetLabelSchema = z.object({
  version: z.enum(['1.0', GENERATOR_VERSION]),
  seed: z.string().min(1),
  transactionCount: z.number().int().positive(),
  normalCustomers: z.array(z.uuid()).max(2_020),
  scenarios: z
    .array(
      z.object({
        ...labelledTransactions,
        variant: z.string().min(1).max(100),
        participantIds: z.array(z.uuid()).min(1).max(20).optional(),
      }),
    )
    .min(1)
    .max(500),
  lookAlikes: z.array(z.object(labelledTransactions)).max(20).default([]),
});
type Labels = z.infer<typeof datasetLabelSchema>;

const probability = z.number().min(0).max(1).nullable();
const nonNegativeCount = z.number().int().nonnegative();
export const coverageScorecardSchema = z.strictObject({
  synthetic: z.literal(true),
  labelHash: z.string().regex(/^[a-f0-9]{64}$/),
  generatorVersion: z.enum(['1.0', GENERATOR_VERSION]),
  transactions: nonNegativeCount,
  evaluations: nonNegativeCount,
  precision: probability,
  recall: probability,
  standardRecall: probability,
  f1: probability,
  normalCustomerDayFalsePositiveRate: probability,
  normalCustomersAlertedShare: probability,
  detectionLatencyP95Ms: z.number().nullable(),
  latencySamples: nonNegativeCount,
  lookAlikes: z
    .array(z.strictObject({ typology: z.string().min(1).max(100), alerted: z.boolean() }))
    .max(20),
  rows: z
    .array(
      z
        .strictObject({
          typology: z.string().min(1).max(100),
          variant: z.string().min(1).max(100),
          injected: nonNegativeCount,
          detected: nonNegativeCount,
          missed: nonNegativeCount,
          recall: probability,
          ruleHits: z.partialRecord(z.enum(RULE_CODES), nonNegativeCount),
        })
        .refine(({ injected, detected, missed }) => detected + missed === injected),
    )
    .max(500),
});
type CoverageScorecard = z.infer<typeof coverageScorecardSchema>;

export async function saveCoverage(db: Executor, aggregate: CoverageScorecard) {
  const scorecard = JSON.stringify(aggregate);
  await db
    .insertInto('coverage_runs')
    .values({
      label_hash: aggregate.labelHash,
      generator_version: aggregate.generatorVersion,
      scorecard,
    })
    .onConflict((conflict) =>
      conflict.column('label_hash').doUpdateSet({
        scorecard,
        created_at: new Date(),
      }),
    )
    .execute();
}

interface EvaluationEvidence {
  txn: string;
  customer: string;
  alert: string | null;
  rule: string | null;
  contributing: string[] | null;
  evaluatedAt: Date;
  postedAt: Date;
}

const ratio = (numerator: number, denominator: number) =>
  denominator ? numerator / denominator : null;

function summarizeScenarios(labels: Labels, observed: EvaluationEvidence[]) {
  const byTransaction = new Map<string, EvaluationEvidence[]>();
  for (const event of observed) {
    for (const txn of new Set([event.txn, ...(event.contributing ?? [])])) {
      const events = byTransaction.get(txn) ?? [];
      events.push(event);
      byTransaction.set(txn, events);
    }
  }
  const relevant = (ids: string[], participants: string[]) =>
    [...new Set(ids.flatMap((id) => byTransaction.get(id) ?? []))].filter((event) =>
      participants.includes(event.customer),
    );
  const injectedAlerts = new Set<string>();
  const latencies: number[] = [];
  const rows = new Map<
    string,
    {
      typology: string;
      variant: string;
      injected: number;
      detected: number;
      ruleHits: Record<string, number>;
    }
  >();
  const misses: { typology: string; variant: string; customerId: string }[] = [];
  for (const scenario of labels.scenarios) {
    const { typology, variant, customerId, transactionIds } = scenario;
    const key = JSON.stringify([typology, variant]);
    const row = rows.get(key) ?? {
      typology,
      variant,
      injected: 0,
      detected: 0,
      ruleHits: Object.fromEntries(RULE_CODES.map((code) => [code, 0])),
    };
    const evidence = relevant(transactionIds, scenario.participantIds ?? [customerId]);
    const alerts = evidence.flatMap((event) => (event.alert ? [event.alert] : []));
    row.injected++;
    if (alerts.length) {
      row.detected++;
      for (const alert of alerts) injectedAlerts.add(alert);
      const completingTxn = transactionIds.at(-1);
      const latency = evidence
        .filter((event) => event.txn === completingTxn)
        .map((event) => event.evaluatedAt.getTime() - event.postedAt.getTime())
        .sort((a, b) => a - b)[0];
      if (latency !== undefined) latencies.push(latency);
    } else {
      misses.push({ typology, variant, customerId });
    }
    for (const code of new Set(evidence.map((event) => event.rule))) {
      if (code && Object.hasOwn(row.ruleHits, code))
        row.ruleHits[code] = (row.ruleHits[code] ?? 0) + 1;
    }
    rows.set(key, row);
  }
  const coverage = [...rows.values()].map((row) => ({
    ...row,
    missed: row.injected - row.detected,
    recall: ratio(row.detected, row.injected),
  }));
  const standard = coverage.filter(({ variant }) => variant === 'Standard');
  latencies.sort((a, b) => a - b);
  return {
    rows: coverage,
    misses,
    injectedAlerts,
    recall: ratio(labels.scenarios.length - misses.length, labels.scenarios.length),
    standardRecall: ratio(
      standard.reduce((total, row) => total + row.detected, 0),
      standard.reduce((total, row) => total + row.injected, 0),
    ),
    detectionLatencyP95Ms: latencies[Math.ceil(0.95 * latencies.length) - 1] ?? null,
    latencySamples: latencies.length,
    lookAlikes: labels.lookAlikes.map(({ typology, customerId, transactionIds }) => ({
      typology,
      alerted: relevant(transactionIds, [customerId]).some((event) => event.alert !== null),
    })),
  };
}

export async function buildScorecard(db: Db, labels: Labels, hash: string) {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (trx) => {
      if (
        await trx
          .selectFrom('outbox_tasks')
          .select('id')
          .where('status', '!=', 'DONE')
          .limit(1)
          .executeTakeFirst()
      ) {
        throw new Error('Process or retry all evaluation tasks before running the scorecard.');
      }
      const loaded = await trx
        .selectFrom('audit_log')
        .select('actor_id')
        .where('action', '=', 'simulation.dataset_loaded')
        .where('resource_id', '=', hash)
        .executeTakeFirst();
      if (!loaded?.actor_id) {
        throw new Error('This label file does not match the dataset loaded in this database.');
      }
      const actorId = loaded.actor_id;
      const { count } = await trx
        .selectFrom('transactions')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('initiated_by', '=', actorId)
        .executeTakeFirstOrThrow();
      if (count !== labels.transactionCount) {
        throw new Error('The loaded dataset has a different number of postings than the labels.');
      }
      const taggedTransactions = [
        ...new Set(
          [...labels.scenarios, ...labels.lookAlikes].flatMap(
            ({ transactionIds }) => transactionIds,
          ),
        ),
      ];
      const observed = await sql<EvaluationEvidence>`
      select t.id as txn, e.customer_id as customer, link.alert_id as alert, result.code as rule,
             result.contributing_txn_ids as contributing, e.created_at as "evaluatedAt",
             t.posted_at as "postedAt"
      from transactions t
      join evaluations e on e.transaction_id = t.id
      left join alert_evaluations link on link.evaluation_id = e.id
      left join evaluation_results result on result.evaluation_id = e.id and result.matched
      where t.initiated_by = ${actorId}
        and (t.id = any(${taggedTransactions}::uuid[]) or result.contributing_txn_ids && ${taggedTransactions}::uuid[])
    `.execute(trx);
      const { injectedAlerts, misses, ...scenarios } = summarizeScenarios(labels, observed.rows);

      const counts = await sql<{
        alertCount: number;
        alertedDays: number;
        alertedCustomers: number;
        businessDays: number;
        expectedEvaluations: number;
        completedEvaluations: number;
      }>`
      with postings as (
        select id, (posted_at at time zone 'Asia/Kolkata')::date as day
        from transactions where initiated_by = ${actorId}
      ), scoped as (
        select p.day, task.customer_id, e.id as evaluation, link.alert_id
        from postings p join outbox_tasks task on task.transaction_id = p.id
        left join evaluations e on e.transaction_id = p.id and e.customer_id = task.customer_id
        left join alert_evaluations link on link.evaluation_id = e.id
      )
      select (select count(distinct alert_id) from scoped) as "alertCount",
             count(distinct (customer_id, day)) filter (where alert_id is not null) as "alertedDays",
             count(distinct customer_id) filter (where alert_id is not null) as "alertedCustomers",
             (select max(day) - min(day) + 1 from postings) as "businessDays",
             (select count(*) from scoped) as "expectedEvaluations",
             (select count(evaluation) from scoped) as "completedEvaluations"
      from scoped where customer_id = any(${labels.normalCustomers}::uuid[])
    `.execute(trx);
      const totals = counts.rows[0];
      if (!totals || totals.expectedEvaluations !== totals.completedEvaluations) {
        throw new Error('The dataset has a completed task without a stored evaluation.');
      }
      const precision = ratio(injectedAlerts.size, totals.alertCount);
      const { recall } = scenarios;
      const f1 =
        precision === null || recall === null
          ? null
          : precision + recall === 0
            ? 0
            : (2 * precision * recall) / (precision + recall);
      const aggregate = coverageScorecardSchema.parse({
        synthetic: true,
        labelHash: hash,
        generatorVersion: labels.version,
        transactions: count,
        precision,
        f1,
        ...scenarios,
        evaluations: totals.completedEvaluations,
        normalCustomerDayFalsePositiveRate: ratio(
          totals.alertedDays,
          totals.businessDays * labels.normalCustomers.length,
        ),
        normalCustomersAlertedShare: ratio(totals.alertedCustomers, labels.normalCustomers.length),
      });
      // Keep per-scenario identities and labels outside the application database.
      await saveCoverage(trx, aggregate);
      return { ...aggregate, misses };
    });
}
