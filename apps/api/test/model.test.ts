import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { UnusualActivityModel, type Facts } from '../src/ml/model';
import { featureColumns } from '../src/ml/feature-columns';
import { buildDailyFeatures } from '../src/ml/daily-features';

const samples = JSON.parse(
  readFileSync(new URL('./fixtures/model-samples.json', import.meta.url), 'utf8'),
) as { facts: Facts; score: number }[];
const model = UnusualActivityModel.load();

describe('approved model', () => {
  it('gives the same scores as scikit-learn', () => {
    expect(samples).toHaveLength(40);
    for (const { facts, score } of samples) {
      expect(model.score(facts).score).toBeCloseTo(score, 6);
    }
  });

  it('gives percentiles from 0 to 100 that rise with the score', () => {
    const percentiles = samples.map(({ facts }) => model.score(facts).percentile);
    expect(percentiles).toEqual(percentiles.toSorted((a, b) => a - b));
    expect(percentiles[0]).toBeLessThan(1);
    expect(percentiles.at(-1)).toBeGreaterThan(99);
  });

  it('explains a score with at most three facts, strongest first', () => {
    const { reasons, score } = model.score(samples.at(-1)!.facts);
    expect(reasons).toHaveLength(3);
    expect(reasons.map((reason) => reason.effect)).toEqual(
      reasons.map((reason) => reason.effect).toSorted((a, b) => b - a),
    );
    const top = reasons[0]!;
    const usual = model.score({ ...samples.at(-1)!.facts, [top.fact]: top.typical });
    expect(score - usual.score).toBeCloseTo(top.effect, 6);
  });

  it('reads only facts the pipeline calculates, and no identity, date or rule result', () => {
    const [row] = buildDailyFeatures(
      [
        {
          id: 't',
          sequence: 1,
          postedAtMs: Date.UTC(2026, 0, 1),
          amountPaise: 100,
          type: 'DEPOSIT',
          direction: 'IN',
          customerInitiated: true,
          payroll: false,
        },
      ],
      { declaredMonthlyTurnoverPaise: 100, accountOpenedAtMs: Date.UTC(2025, 0, 1) },
    );
    const facts = Object.keys(featureColumns(row!));
    expect(facts.filter((name) => name !== 'day' && name !== 'through_seq')).toEqual(model.columns);
  });

  it('refuses a missing fact and a file for another model', () => {
    expect(() => model.score({})).toThrow('needs the fact postings');
    const other = gzipSync(JSON.stringify({ modelVersion: 'another' }));
    expect(() => new UnusualActivityModel(other)).toThrow();
  });
});

it('stays out of the rules, posting and approval code, and so does the ring finder', () => {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.ts') && !/^(ml|demo|db)\//.test(name));
  const using = (pattern: RegExp) =>
    files.filter((name) => pattern.test(readFileSync(new URL(name, src), 'utf8')));
  // A score is shown beside its alert. A ring has its own page, and a case can keep it as evidence.
  expect(using(/anomaly_scores|\/ml\/(?!saved-rings)/)).toEqual(['routes/alerts.ts']);
  expect(using(/\bring_\w+|'rings'|\/ml\/saved-rings/)).toEqual([
    'routes/cases.ts',
    'routes/rings.ts',
  ]);
});
