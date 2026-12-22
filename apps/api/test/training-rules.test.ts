import type { TransactionType } from '@cleartrail/core';
import { expect, it } from 'vitest';
import { TRAINING_DATA_VERSION, TRAINING_START } from '../src/ml/training-data';
import type { TrainingHistory } from '../src/ml/training-features';
import { trainingRuleScores } from '../src/ml/training-rules';

const DAY = 86_400_000;
const people = ['asha', 'ravi', 'meena'];

function bank(
  ...postings: [day: number, source: string, target: string, amount: number][]
): TrainingHistory {
  return {
    generatorVersion: TRAINING_DATA_VERSION,
    owners: Object.fromEntries(people.map((name) => [`acc-${name}`, name])),
    profiles: Object.fromEntries(
      people.map((name) => [
        name,
        {
          occupation: 'SALARIED' as const,
          declaredMonthlyTurnoverPaise: 1_000_000_000,
          accountOpenedAt: TRAINING_START - 800 * DAY,
        },
      ]),
    ),
    transactions: postings.map(([day, source, target, amountPaise], index) => ({
      id: `t${index}`,
      at: TRAINING_START + day * DAY + 12 * 3_600_000,
      source,
      target,
      amountPaise,
      type: (source.startsWith('acc') ? 'TRANSFER' : 'DEPOSIT') satisfies TransactionType,
    })),
  };
}

it('scores a large deposit with the bank rules and ignores a small one', () => {
  const rows = trainingRuleScores(
    bank([0, 'INTERNAL_CASH', 'acc-asha', 100_000_001], [1, 'INTERNAL_CASH', 'acc-ravi', 5_000]),
    '2026-01-01',
  );
  // High value adds 40 points, and first use of an account idle for 800 days adds 30.
  expect(rows).toEqual([{ customer_id: 'asha', day: '2026-01-01', score: 70, alert: 1 }]);
});

it('uses earlier transfers to recognise a circular flow', () => {
  const input = bank(
    [0, 'INTERNAL_CASH', 'acc-asha', 50_000_000],
    [1, 'acc-asha', 'acc-ravi', 40_000_000],
    [2, 'acc-ravi', 'acc-meena', 39_000_000],
    [3, 'acc-meena', 'acc-asha', 38_000_000],
  );
  const closing = trainingRuleScores(input, '2026-01-04').find(
    (row) => row.customer_id === 'meena',
  );
  expect(closing).toMatchObject({ day: '2026-01-04', alert: 1 });
  const broken = { ...input, transactions: input.transactions.filter(({ id }) => id !== 't2') };
  const without = trainingRuleScores(broken, '2026-01-04').find(
    (row) => row.customer_id === 'meena',
  );
  expect(without?.score ?? 0).toBeLessThan(closing!.score);
});

it('returns only days from the requested date', () => {
  const input = bank([0, 'INTERNAL_CASH', 'acc-asha', 100_000_001]);
  expect(trainingRuleScores(input, '2026-01-02')).toEqual([]);
});
