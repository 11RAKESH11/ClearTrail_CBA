import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { CONFIRMATION, FIRST_TEST, PATTERNS_FOUND, type ModelTest } from './modelResults';

const read = (name: string) =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../docs', name), 'utf8'));

it.each<[string, ModelTest]>([
  ['ml-model-results.json', FIRST_TEST],
  ['ml-model-confirmation.json', CONFIRMATION],
])('shows the figures published in %s', (file, shown) => {
  const { averages, unseenPatternRecallAt20, banks, candidate, passed } = read(file);
  expect(shown).toEqual({
    candidate,
    passed,
    banks: banks.length,
    suspicious: banks.reduce(
      (sum: number, bank: { suspicious: number }) => sum + bank.suspicious,
      0,
    ),
    precision: Object.fromEntries(
      Object.keys(shown.precision).map((method) => [method, averages[method].precisionAt20]),
    ),
    unseen: unseenPatternRecallAt20.average,
  });
});

it('shows every pattern from the confirmation', () => {
  const { cases, isolationForest } = read('ml-model-confirmation.json').unseenPatternRecallAt20;
  expect(Object.fromEntries(PATTERNS_FOUND.map(([name, , found]) => [name, found]))).toEqual(
    isolationForest,
  );
  expect(Object.fromEntries(PATTERNS_FOUND.map(([name, customers]) => [name, customers]))).toEqual(
    cases,
  );
});
