import { describe, expect, it } from 'vitest';
import {
  evaluateTransaction,
  scoreRuleResults,
  type MonitoringCustomer,
  type MonitoringTransaction,
} from './monitoring';
import { RULE_CATALOGUE, validateRuleParameters, type RuleCode } from './rule-catalogue';

const MINUTE = 60_000;
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-02T18:30:00Z');
const customer: MonitoringCustomer = {
  risk: 'LOW',
  accountOpenedAtMs: NOW - DAY * 365,
  declaredMonthlyTurnoverPaise: 10_000_000,
};
const rules = RULE_CATALOGUE.map((rule) => ({ ...rule, versionId: `${rule.code}-v1`, version: 1 }));

function movement(
  sequence: number,
  overrides: Partial<MonitoringTransaction> = {},
): MonitoringTransaction {
  return {
    id: `t${sequence}`,
    sequence,
    postedAtMs: NOW,
    amountPaise: 1_000_000,
    type: 'TRANSFER',
    direction: 'OUT',
    customerInitiated: true,
    payroll: false,
    ...overrides,
  };
}

function ruleResult(
  code: RuleCode,
  transaction: MonitoringTransaction,
  history: MonitoringTransaction[] = [],
  profile = customer,
) {
  return evaluateTransaction(
    transaction,
    profile,
    rules.filter((rule) => rule.code === code),
    history,
  ).results[0];
}

describe('transaction monitoring', () => {
  it('applies the strict R01 threshold to initiators and excludes receivers', () => {
    expect(ruleResult('R01', movement(1, { amountPaise: 100_000_000 }))).toMatchObject({
      matched: false,
      points: 0,
    });
    expect(ruleResult('R01', movement(1, { amountPaise: 100_000_001 }))).toMatchObject({
      matched: true,
      points: 40,
      observed: { excessPaise: 1 },
    });
    expect(
      ruleResult(
        'R01',
        movement(1, {
          amountPaise: 100_000_001,
          direction: 'IN',
          customerInitiated: false,
        }),
      ),
    ).toBeUndefined();
  });

  it('counts the R02 trigger once and excludes the start edge and later sequences', () => {
    const history = Array.from({ length: 4 }, (_, i) =>
      movement(i + 1, { postedAtMs: NOW - MINUTE }),
    );
    const edge = movement(5, { postedAtMs: NOW - 10 * MINUTE });
    const trigger = movement(6);
    const later = movement(7);
    const result = ruleResult('R02', trigger, [trigger, ...history, edge, later, history[0]!]);
    expect(result).toMatchObject({ matched: false, observed: { count: 5 } });
    expect(result?.contributingTxnIds).not.toContain(later.id);
    expect(
      ruleResult('R02', trigger, [...history, { ...edge, postedAtMs: edge.postedAtMs + 1 }]),
    ).toMatchObject({
      matched: true,
      observed: { count: 6 },
    });
  });

  it('requires three R03 movements in the inclusive band and same direction', () => {
    const history = [
      movement(1, { amountPaise: 89_999_999, postedAtMs: NOW - 5 * DAY }),
      movement(2, { amountPaise: 90_000_000, postedAtMs: NOW - 6 * DAY }),
      movement(3, { amountPaise: 100_000_000, postedAtMs: NOW - DAY }),
      movement(4, { amountPaise: 100_000_000, postedAtMs: NOW - 7 * DAY }),
      movement(5, { amountPaise: 90_000_000, postedAtMs: NOW - DAY, type: 'WITHDRAWAL' }),
    ];
    expect(ruleResult('R03', movement(6, { amountPaise: 100_000_000 }), history)).toMatchObject({
      matched: true,
      contributingTxnIds: ['t2', 't3', 't6'],
      observed: { count: 3, totalPaise: 290_000_000 },
    });
    expect(ruleResult('R03', movement(6, { amountPaise: 100_000_001 }), history)).toMatchObject({
      matched: false,
      observed: { count: 2, triggerInBand: false },
    });
  });

  it('matches R04 at 80% of a qualifying prior credit and excludes payroll', () => {
    const credit = movement(2, {
      direction: 'IN',
      customerInitiated: false,
      amountPaise: 20_000_000,
      postedAtMs: NOW - MINUTE,
    });
    const beforeCredit = movement(1, { postedAtMs: NOW - 2 * MINUTE });
    const deposit = movement(3, { direction: 'IN', type: 'DEPOSIT', amountPaise: 30_000_000 });
    const outflow = movement(4, { amountPaise: 16_000_000 });
    expect(ruleResult('R04', outflow, [beforeCredit, credit, deposit])).toMatchObject({
      matched: true,
      contributingTxnIds: ['t2', 't4'],
      observed: { outflowPercent: 80 },
    });
    expect(
      ruleResult('R04', { ...outflow, amountPaise: 15_999_999 }, [beforeCredit, credit]),
    ).toMatchObject({ matched: false });
    expect(ruleResult('R04', outflow, [{ ...credit, payroll: true }])).toMatchObject({
      matched: false,
      observed: { reason: 'NO_QUALIFYING_CREDIT' },
    });
    expect(ruleResult('R04', outflow, [{ ...credit, postedAtMs: NOW - DAY }])).toMatchObject({
      matched: false,
    });
  });

  it('matches R05 from 180 elapsed days and uses opening as first-activity fallback', () => {
    const trigger = movement(2, { amountPaise: 10_000_000 });
    const earlier = movement(1, { postedAtMs: NOW - 180 * DAY });
    expect(ruleResult('R05', trigger, [earlier])).toMatchObject({
      matched: true,
      observed: { idleDays: 180 },
    });
    expect(
      ruleResult('R05', trigger, [{ ...earlier, postedAtMs: earlier.postedAtMs + 1 }]),
    ).toMatchObject({
      matched: false,
      observed: { idleDays: 179 },
    });
    expect(ruleResult('R05', trigger, [], { ...customer, accountOpenedAtMs: NOW })).toMatchObject({
      matched: false,
    });
    expect(ruleResult('R05', { ...trigger, amountPaise: 9_999_999 }, [earlier])).toMatchObject({
      matched: false,
    });
  });

  it('uses prior IST days for the R06 baseline and reports insufficient active days', () => {
    const history = Array.from({ length: 20 }, (_, i) =>
      movement(i + 1, { postedAtMs: NOW - (20 - i) * DAY }),
    );
    const trigger = movement(22, { amountPaise: 5_000_000 });
    expect(ruleResult('R06', trigger, history.slice(1))).toMatchObject({
      matched: false,
      observed: { activeDays: 19, reason: 'INSUFFICIENT_HISTORY' },
    });
    expect(ruleResult('R06', movement(22), history)).toMatchObject({
      matched: false,
      observed: { activeDays: 20, deviation: 0, medianPaise: 1_000_000 },
    });
    const beforeMidnight = movement(21, { postedAtMs: NOW - 1, amountPaise: 500_000 });
    expect(ruleResult('R06', trigger, [...history, beforeMidnight])).toMatchObject({
      matched: true,
      observed: { activeDays: 20, todayPaise: 5_000_000 },
    });
  });

  it('requires a strict R07 multiplier and an inclusive minimum even for zero turnover', () => {
    const credit = movement(1, {
      direction: 'IN',
      customerInitiated: false,
      amountPaise: 30_000_000,
    });
    expect(ruleResult('R07', credit)).toMatchObject({
      matched: false,
      observed: { ratio: 3 },
    });
    expect(ruleResult('R07', { ...credit, amountPaise: 30_000_001 })).toMatchObject({
      matched: true,
    });
    const zeroTurnover = { ...customer, declaredMonthlyTurnoverPaise: 0 };
    expect(
      ruleResult('R07', { ...credit, amountPaise: 10_000_000 }, [], zeroTurnover),
    ).toMatchObject({
      matched: true,
      observed: { ratio: null },
    });
    expect(
      ruleResult('R07', { ...credit, amountPaise: 9_999_999 }, [], zeroTurnover),
    ).toMatchObject({ matched: false });
    expect(ruleResult('R07', { ...credit, direction: 'BOTH' })).toMatchObject({
      matched: false,
      observed: { creditsPaise: 0 },
    });
    expect(
      ruleResult('R07', credit, [], { ...customer, declaredMonthlyTurnoverPaise: null }),
    ).toMatchObject({
      matched: false,
      observed: { reason: 'MISSING_DECLARATION' },
    });
  });

  it('omits disabled rule versions and validates all catalogue defaults', () => {
    for (const rule of rules)
      expect(validateRuleParameters(rule.code, rule.params)).toEqual(rule.params);
    const disabled = { ...rules[0]!, enabled: false };
    expect(
      evaluateTransaction(movement(1, { amountPaise: 100_000_001 }), customer, [disabled], [])
        .results,
    ).toEqual([]);
    expect(() =>
      validateRuleParameters('R03', {
        minAmountPaise: 100_000_000,
        maxAmountPaise: 90_000_000,
        minCount: 3,
        windowDays: 7,
      }),
    ).toThrow(RangeError);
    expect(() => validateRuleParameters('R01', { amountThresholdPaise: 3, unknown: 1 })).toThrow(
      RangeError,
    );
  });
});

describe('scoring', () => {
  it.each([
    [['R01'], 'LOW', 40, 'HIGH', true],
    [['R03'], 'LOW', 50, 'HIGH', true],
    [['R02'], 'LOW', 25, 'MEDIUM', true],
    [['R02'], 'HIGH', 45, 'MEDIUM', true],
    [['R02', 'R03'], 'LOW', 75, 'HIGH', true],
    [['R01', 'R02'], 'MEDIUM', 75, 'HIGH', true],
    [['R01', 'R02'], 'HIGH', 85, 'CRITICAL', true],
    [['R06'], 'LOW', 25, 'MEDIUM', true],
    [['R07'], 'LOW', 20, 'MEDIUM', true],
    [['R06', 'R07'], 'MEDIUM', 55, 'MEDIUM', true],
    [[], 'HIGH', 0, 'LOW', false],
  ] as const)('scores %j for %s risk', (codes, risk, score, level, alertRequired) => {
    const results = RULE_CATALOGUE.filter((rule) =>
      (codes as readonly string[]).includes(rule.code),
    ).map((rule) => ({ ...rule, matched: true }));
    expect(scoreRuleResults(results, risk)).toMatchObject({ score, level, alertRequired });
  });

  it('alerts on a by-score rule only once the total reaches 61', () => {
    const byScore = (points: number) =>
      scoreRuleResults([{ matched: true, points, floor: null, policy: 'BY_SCORE' }], 'LOW');
    expect(byScore(60)).toMatchObject({ level: 'MEDIUM', alertRequired: false });
    expect(byScore(61)).toMatchObject({ level: 'HIGH', alertRequired: true });
  });

  it('preserves the raw score and applies floors only to matched rules', () => {
    const results = [
      { matched: true, points: 80, floor: null, policy: 'BY_SCORE' },
      { matched: true, points: 30, floor: null, policy: 'BY_SCORE' },
      { matched: false, points: 50, floor: 'HIGH', policy: 'ALWAYS' },
    ] as const;
    expect(scoreRuleResults(results, 'HIGH')).toEqual({
      rawPoints: 130,
      score: 100,
      contextPoints: 20,
      floor: null,
      level: 'CRITICAL',
      alertRequired: true,
    });
  });
});
