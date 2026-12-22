import type { TransactionType } from '@cleartrail/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AlertEvaluation, AlertRuleResult } from '../api/alerts';
import { explainRule } from '../explainAlert';
import { AlertSummary } from './AlertSummary';

type Values = Record<string, unknown>;
const explain = (code: string, type: TransactionType, observed: Values, threshold: Values = {}) =>
  explainRule({ code, description: 'Rule description.', observed, threshold }, type);

describe('explainRule', () => {
  it.each<[string, TransactionType, Values, Values, string]>([
    [
      'R01',
      'DEPOSIT',
      { amountPaise: 115_000_000 },
      { amountThresholdPaise: 100_000_000 },
      'A cash deposit of ₹11,50,000 is above the ₹10,00,000 limit.',
    ],
    [
      'R02',
      'PAYMENT',
      { count: 6 },
      { countThreshold: 5, windowMinutes: 10 },
      'The customer made 6 transactions within 10 minutes. The limit is 5.',
    ],
    [
      'R03',
      'DEPOSIT',
      { count: 3, totalPaise: 285_500_000, direction: 'DEPOSIT' },
      { minAmountPaise: 90_000_000, maxAmountPaise: 100_000_000, windowDays: 7 },
      'The customer made 3 cash deposits of between ₹9,00,000 and ₹10,00,000 within 7 days, ₹28,55,000 in total. A large sum may have been split to stay under a limit.',
    ],
    [
      'R04',
      'TRANSFER',
      { creditPaise: 53_000_000, outflowPaise: 51_000_000, elapsedMinutes: 73 },
      {},
      '₹5,30,000 came in, and ₹5,10,000 went out again within 1 hour 13 minutes. The account may only be passing money along.',
    ],
    [
      'R05',
      'DEPOSIT',
      { idleDays: 296, amountPaise: 15_000_000 },
      {},
      'A cash deposit of ₹1,50,000 came after 296 days without any activity by the customer.',
    ],
    [
      'R06',
      'PAYMENT',
      { todayPaise: 11_276_800, medianPaise: 119_650 },
      {},
      '₹1,12,768 went out in one day. On a usual day it is about ₹1,197.',
    ],
    [
      'R07',
      'TRANSFER',
      { creditsPaise: 91_500_000, declaredMonthlyTurnoverPaise: 15_000_000, ratio: 6.1 },
      { windowDays: 30 },
      '₹9,15,000 came in within 30 days. That is 6.1 times the ₹1,50,000 a month the customer declared.',
    ],
    [
      'R07',
      'DEPOSIT',
      { creditsPaise: 91_500_000, declaredMonthlyTurnoverPaise: 0, ratio: null },
      { windowDays: 30 },
      '₹9,15,000 came in within 30 days, but the customer declared no monthly turnover.',
    ],
    [
      'R08',
      'TRANSFER',
      { direction: 'IN', distinctCount: 11, totalPaise: 11_275_000 },
      { windowHours: 12 },
      'The customer received money from 11 different accounts within 12 hours, ₹1,12,750 in total.',
    ],
    [
      'R08',
      'PAYMENT',
      { direction: 'OUT', distinctCount: 10, totalPaise: 4_450_000 },
      { windowHours: 12 },
      'The customer sent money to 10 different accounts within 12 hours, ₹44,500 in total.',
    ],
    [
      'R09',
      'TRANSFER',
      {
        amountsPaise: [55_000_000, 53_000_000, 51_000_000],
        postedTimesMs: [1_797_741_300_000, 1_797_745_680_000, 1_797_750_060_000],
      },
      {},
      '₹5,50,000 left one account, passed through 2 others and came back as ₹5,10,000, 2 hours 26 minutes later.',
    ],
  ])('explains %s for a %s', (code, type, observed, threshold, text) => {
    expect(explain(code, type, observed, threshold)).toBe(text);
  });

  it('uses the rule description when figures are missing or the rule is unknown', () => {
    expect(explain('R01', 'DEPOSIT', {})).toBe('Rule description.');
    expect(explain('R09', 'TRANSFER', { amountsPaise: 'x' })).toBe('Rule description.');
    expect(explain('R99', 'DEPOSIT', {})).toBe('Rule description.');
  });
});

describe('AlertSummary', () => {
  const evaluation = (id: string, postedAt: string) =>
    ({ id, postedAt, transactionType: 'DEPOSIT' }) as AlertEvaluation;
  const result = (evaluationId: string, values: Partial<AlertRuleResult>) =>
    ({
      evaluationId,
      code: 'R01',
      name: 'High value',
      description: 'Rule description.',
      matched: true,
      points: 40,
      observed: {},
      threshold: { amountThresholdPaise: 100_000_000 },
      ...values,
    }) as AlertRuleResult;

  it('lists each matched rule once, strongest first, with its latest figures', () => {
    render(
      <AlertSummary
        detail={{
          evaluations: [
            evaluation('new', '2026-12-20T06:00:00Z'),
            evaluation('old', '2026-12-17T06:00:00Z'),
          ],
          results: [
            result('old', { observed: { amountPaise: 110_000_000 } }),
            result('new', { observed: { amountPaise: 120_000_000 } }),
            result('new', { code: 'R03', name: 'Structuring', points: 50 }),
            result('new', { code: 'R05', name: 'Dormant reactivation', matched: false }),
          ],
        }}
      />,
    );
    const reasons = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toHaveTextContent('Structuring');
    expect(reasons[1]).toHaveTextContent('A cash deposit of ₹12,00,000');
    expect(reasons[1]).toHaveTextContent('Matched on 2 transactions');
  });

  it('shows nothing when no rule matched', () => {
    const { container } = render(<AlertSummary detail={{ evaluations: [], results: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
