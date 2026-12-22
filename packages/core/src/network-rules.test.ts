import { expect, it } from 'vitest';
import { evaluateTransaction, type MonitoringTransaction } from './monitoring';
import { findTransferCycle, type NetworkTransfer } from './network-rules';
import { RULE_CATALOGUE, validateRuleParameters } from './rule-catalogue';

const NOW = Date.parse('2026-12-03T10:00:00Z');
const HOUR_MS = 3_600_000;

const rules = RULE_CATALOGUE.map((rule) => ({ ...rule, versionId: rule.code, version: 1 }));
const customer = {
  risk: 'LOW',
  accountOpenedAtMs: NOW - HOUR_MS,
  declaredMonthlyTurnoverPaise: 0,
} as const;

function credit(sequence: number, counterpartyId: string): MonitoringTransaction {
  return {
    id: `tx${sequence}`,
    type: 'TRANSFER',
    sequence,
    postedAtMs: NOW - (10 - sequence) * 1000,
    amountPaise: 10_000,
    direction: 'IN',
    customerInitiated: false,
    payroll: false,
    counterpartyId,
  };
}

it('R08 matches at ten distinct same-direction counterparties and excludes the 12-hour edge', () => {
  const history = Array.from({ length: 9 }, (_, index) => credit(index + 1, `acct${index + 1}`));
  const fanIn = rules.filter((rule) => rule.code === 'R08');
  const duplicated = evaluateTransaction(credit(10, 'acct9'), customer, fanIn, history);
  expect(duplicated.results[0]).toMatchObject({ matched: false, observed: { distinctCount: 9 } });
  const matched = evaluateTransaction(credit(10, 'acct10'), customer, fanIn, history);
  expect(matched).toMatchObject({ level: 'MEDIUM', score: 30, alertRequired: true });
  expect(matched.results[0]).toMatchObject({
    matched: true,
    observed: { distinctCount: 10, direction: 'IN' },
  });
  const firstAtWindowStart = { ...history[0]!, postedAtMs: NOW - 12 * HOUR_MS };
  const edgeResult = evaluateTransaction(credit(10, 'acct10'), customer, fanIn, [
    firstAtWindowStart,
    ...history.slice(1),
  ]);
  expect(edgeResult.results[0]?.matched).toBe(false);
  const wrongDirection = { ...history[0]!, direction: 'OUT' as const };
  expect(
    evaluateTransaction(credit(10, 'acct10'), customer, fanIn, [
      wrongDirection,
      ...history.slice(1),
    ]).results[0]?.matched,
  ).toBe(false);
});

function hop(
  id: string,
  sourceAccountId: string,
  targetAccountId: string,
  hoursBefore: number,
  amountPaise: number,
): NetworkTransfer {
  return {
    id,
    sourceAccountId,
    targetAccountId,
    postedAtMs: NOW - hoursBefore * HOUR_MS,
    amountPaise,
  };
}

const aToB = hop('A-B', 'A', 'B', 2, 50_000_000);
const bToC = hop('B-C', 'B', 'C', 1, 45_000_000);
const cToA = hop('C-A', 'C', 'A', 0, 42_000_000);
const defaults = validateRuleParameters('R09', rules.find((rule) => rule.code === 'R09')!.params);

it('R09 finds a chronological three-account ring only for the closing transfer initiator', () => {
  const trigger: MonitoringTransaction = {
    ...cToA,
    sequence: 2,
    type: 'TRANSFER',
    direction: 'OUT',
    customerInitiated: true,
    payroll: false,
  };
  const cycleRules = rules.filter((rule) => rule.code === 'R09');
  const network = { edges: [bToC, aToB] };
  const evaluation = evaluateTransaction(trigger, customer, cycleRules, [], network);
  expect(evaluation).toMatchObject({ score: 50, level: 'HIGH', alertRequired: true });
  expect(evaluation.results[0]).toMatchObject({
    matched: true,
    contributingTxnIds: ['A-B', 'B-C', 'C-A'],
    observed: { hops: 3, accountPath: ['A', 'B', 'C', 'A'], truncated: false },
  });
  expect(
    evaluateTransaction(
      { ...trigger, direction: 'IN', customerInitiated: false },
      customer,
      cycleRules,
      [],
      network,
    ).results,
  ).toEqual([]);
});

it('R09 rejects reverse order, retention outside 80–100%, and cycles outside length and window', () => {
  expect(
    findTransferCycle(
      cToA,
      { edges: [{ ...aToB, postedAtMs: bToC.postedAtMs + 1 }, bToC] },
      defaults,
    ).path,
  ).toEqual([]);
  expect(
    findTransferCycle(cToA, { edges: [aToB, { ...bToC, amountPaise: 39_999_999 }] }, defaults).path,
  ).toEqual([]);
  expect(
    findTransferCycle(cToA, { edges: [aToB, { ...bToC, amountPaise: 50_000_001 }] }, defaults).path,
  ).toEqual([]);
  expect(
    findTransferCycle(cToA, { edges: [hop('direct', 'A', 'C', 1, 44_000_000)] }, defaults).path,
  ).toEqual([]);
  expect(
    findTransferCycle(
      cToA,
      { edges: [{ ...aToB, postedAtMs: NOW - 7 * 24 * HOUR_MS }, bToC] },
      defaults,
    ).path,
  ).toEqual([]);
  const tooLong = Array.from({ length: 5 }, (_, index) =>
    hop(
      `e${index}`,
      ['A', 'B', 'D', 'E', 'F'][index]!,
      ['B', 'D', 'E', 'F', 'C'][index]!,
      5 - index,
      42_000_000,
    ),
  );
  expect(findTransferCycle(cToA, { edges: tooLong }, defaults).path).toEqual([]);
  const inclusive = [hop('exact1', 'A', 'B', 2, 6_250_000), hop('exact2', 'B', 'C', 1, 5_000_000)];
  expect(
    findTransferCycle({ ...cToA, amountPaise: 5_000_000 }, { edges: inclusive }, defaults).path,
  ).toHaveLength(3);
  expect(
    findTransferCycle({ ...cToA, amountPaise: 4_999_999 }, { edges: inclusive }, defaults).path,
  ).toEqual([]);
  expect(findTransferCycle(cToA, { edges: [], truncated: true }, defaults)).toEqual({
    path: [],
    truncated: true,
  });
});
