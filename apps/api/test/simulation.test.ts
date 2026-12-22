import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { generateDataset } from '../src/simulation/dataset';
import { loadDataset } from '../src/simulation/load';
import {
  buildScorecard,
  coverageScorecardSchema,
  datasetLabelSchema,
  saveCoverage,
} from '../src/simulation/scorecard';
import { processEvaluationTask } from '../src/monitoring/tasks';
import { db, resetDb } from './helpers';

beforeEach(resetDb);
afterAll(() => db.destroy());

it('builds the complete reference dataset with a supported mix and innocent look-alikes', () => {
  const reference = generateDataset({ seed: 'reference', instances: 20 });
  expect(reference.customers).toHaveLength(500);
  expect(reference.customers.reduce((count, { accounts }) => count + accounts.length, 0)).toBe(800);
  expect(reference.transactions).toHaveLength(100_000);
  expect(reference.labels.scenarios).toHaveLength(200);
  expect(reference.labels.lookAlikes).toHaveLength(4);
  expect(
    reference.labels.scenarios.find(({ typology }) => typology === 'Circular flow')?.participantIds,
  ).toHaveLength(3);
});

it('reproduces the ledger and all labelled variants from a seed', async () => {
  const options = {
    seed: 'reproducible-example',
    customers: 3,
    normalTransactions: 12,
    instances: 4,
  };
  const dataset = generateDataset(options);
  expect(generateDataset(options)).toEqual(dataset);
  expect(generateDataset({ ...options, seed: 'other' }).transactions[0]?.id).not.toBe(
    dataset.transactions[0]?.id,
  );
  expect(dataset.labels.scenarios).toHaveLength(40);
  expect(dataset.labels.scenarios.filter(({ variant }) => variant === 'Evasive')).toHaveLength(10);
  const hash = createHash('sha256').update(JSON.stringify(dataset.labels)).digest('hex');
  await db.transaction().execute((trx) => loadDataset(trx, dataset, 'unused-fixture-hash', hash));
  const reconcile = await sql<{ count: number }>`
    select count(*) as count from accounts a
      where a.balance_paise <> coalesce((
        select sum(case when direction = 'CREDIT' then amount_paise else -amount_paise end)
        from ledger_entries where account_id = a.id
      ), 0)
  `.execute(db);
  expect(reconcile.rows).toEqual([{ count: 0 }]);
  const postings = await db.selectFrom('transactions').select('id').execute();
  expect(postings).toHaveLength(dataset.labels.transactionCount);
  expect(await db.selectFrom('evaluations').select('id').execute()).toEqual([]);
  await expect(
    db.transaction().execute((trx) => loadDataset(trx, dataset, 'unused-fixture-hash', hash)),
  ).rejects.toThrow('requires an empty demonstration database');
  expect(await db.selectFrom('transactions').select('id').execute()).toHaveLength(postings.length);
});

it('refuses premature scorecards, then reports a matching standard alert and a missed variant', async () => {
  const dataset = generateDataset({
    seed: 'scorecard-proof',
    customers: 1,
    normalTransactions: 0,
    instances: 4,
    typologies: ['dormant'],
  });
  const labels = datasetLabelSchema.parse(dataset.labels);
  const hash = createHash('sha256').update(JSON.stringify(labels)).digest('hex');
  await db.transaction().execute((trx) => loadDataset(trx, dataset, 'unused-fixture-hash', hash));
  await expect(buildScorecard(db, labels, hash)).rejects.toThrow('Process or retry');
  for (;;) {
    const processed = await processEvaluationTask(db);
    if (!processed) break;
    expect(processed.status).toBe('DONE');
  }
  await expect(buildScorecard(db, labels, '0'.repeat(64))).rejects.toThrow('does not match');
  const scorecard = await buildScorecard(db, labels, hash);
  expect(scorecard).toMatchObject({
    synthetic: true,
    recall: 0.75,
    standardRecall: 1,
    misses: [{ typology: 'Dormant reactivation', variant: 'Evasive' }],
    rows: expect.arrayContaining([
      expect.objectContaining({
        typology: 'Dormant reactivation',
        detected: 3,
        ruleHits: expect.objectContaining({ R05: 3 }),
      }),
    ]),
  });
  const stored = await db.selectFrom('coverage_runs').select('scorecard').executeTakeFirstOrThrow();
  expect(stored.scorecard).not.toHaveProperty('misses');
  expect(stored.scorecard).not.toHaveProperty('normalCustomers');
  expect(() => coverageScorecardSchema.parse(scorecard)).toThrow();
  const transferable = coverageScorecardSchema.parse(stored.scorecard);
  await saveCoverage(db, transferable);
  expect(await db.selectFrom('coverage_runs').select('label_hash').execute()).toEqual([
    { label_hash: hash },
  ]);
}, 45_000);
