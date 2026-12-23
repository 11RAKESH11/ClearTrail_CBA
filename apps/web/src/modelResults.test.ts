import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { RING_STRENGTHS } from './api/rings';
import {
  CONFIRMATION,
  FIRST_TEST,
  PATTERNS_FOUND,
  RING_TEST,
  type ModelTest,
} from './modelResults';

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

it('shows the figures published for the ring finder', () => {
  const { passed, banks, rings, methods } = read('ring-finder-results.json');
  expect(RING_TEST).toEqual({
    passed,
    banks: banks.length,
    rings,
    methods: Object.fromEntries(
      Object.keys(RING_TEST.methods).map((method) => {
        const { found, opened, innocent, unrelated } = methods[method];
        return [method, { found, opened, wrong: innocent + unrelated }];
      }),
    ),
  });
});

it('shows what each strength of a ring meant in the practice banks', () => {
  const { strengths } = read('ring-finder-strength.json');
  expect(RING_STRENGTHS.map(({ from, groups, rings }) => ({ from, groups, rings }))).toEqual(
    strengths.toReversed(),
  );
});
