import { istDay, type CustomerRiskRating } from './customer-risk';
import { assertPaise } from './money';
import { findTransferCycle, type MonitoringNetwork } from './network-rules';
import {
  RISK_LEVELS,
  validateRuleParameters,
  type AlertPolicy,
  type RiskLevel,
  type RuleCode,
  type RuleParameters,
  type RuleVersion,
} from './rule-catalogue';
import type { TransactionType } from './transactions';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface MonitoringTransaction {
  id: string;
  sequence: number;
  postedAtMs: number;
  amountPaise: number;
  type: TransactionType;
  direction: 'IN' | 'OUT' | 'BOTH';
  customerInitiated: boolean;
  payroll: boolean;
  sourceAccountId?: string;
  targetAccountId?: string;
  counterpartyId?: string;
}

export interface MonitoringCustomer {
  risk: CustomerRiskRating;
  declaredMonthlyTurnoverPaise: number | null;
  accountOpenedAtMs: number;
}

type EvidenceValue = number | string | boolean | null | (string | number)[];

interface RuleEvidence {
  matched: boolean;
  observed: Record<string, EvidenceValue>;
  threshold: Record<string, number>;
  contributingTxnIds: string[];
}

export interface RuleResult extends RuleEvidence {
  code: RuleCode;
  versionId: string;
  version: number;
  points: number;
  floor: RiskLevel | null;
  policy: AlertPolicy;
}

interface ScoringResult {
  rawPoints: number;
  score: number;
  contextPoints: number;
  floor: RiskLevel | null;
  level: RiskLevel;
  alertRequired: boolean;
}

export interface TransactionEvaluation extends ScoringResult {
  results: RuleResult[];
}

function totalAmounts(transactions: readonly MonitoringTransaction[]): number {
  const total = transactions.reduce((sum, transaction) => sum + transaction.amountPaise, 0);
  assertPaise(total);
  return total;
}

function highValue(
  transaction: MonitoringTransaction,
  params: RuleParameters<'R01'>,
): RuleEvidence {
  const excessPaise = Math.max(transaction.amountPaise - params.amountThresholdPaise, 0);
  return {
    matched: excessPaise > 0,
    observed: { amountPaise: transaction.amountPaise, excessPaise },
    threshold: params,
    contributingTxnIds: [transaction.id],
  };
}

function highFrequency(
  transaction: MonitoringTransaction,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R02'>,
): RuleEvidence {
  const start = transaction.postedAtMs - params.windowMinutes * MINUTE_MS;
  const movements = history.filter((item) => item.postedAtMs > start && item.customerInitiated);
  return {
    matched: movements.length > params.countThreshold,
    observed: { count: movements.length },
    threshold: params,
    contributingTxnIds: movements.map((item) => item.id),
  };
}

function structuringDirection(transaction: MonitoringTransaction) {
  if (transaction.type === 'DEPOSIT' || transaction.type === 'WITHDRAWAL') return transaction.type;
  return 'OUTGOING';
}

function structuring(
  transaction: MonitoringTransaction,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R03'>,
): RuleEvidence {
  const start = transaction.postedAtMs - params.windowDays * DAY_MS;
  const direction = structuringDirection(transaction);
  const isInBand = (item: MonitoringTransaction) =>
    item.amountPaise >= params.minAmountPaise && item.amountPaise <= params.maxAmountPaise;
  const movements = history.filter(
    (item) =>
      item.postedAtMs > start &&
      item.customerInitiated &&
      structuringDirection(item) === direction &&
      isInBand(item),
  );
  const triggerInBand = isInBand(transaction);
  return {
    matched: triggerInBand && movements.length >= params.minCount,
    observed: {
      count: movements.length,
      totalPaise: totalAmounts(movements),
      direction,
      triggerInBand,
    },
    threshold: params,
    contributingTxnIds: movements.map((item) => item.id),
  };
}

interface PassThroughEvidence {
  credit: MonitoringTransaction;
  outflowCount: number;
  outflowPaise: number;
  matched: boolean;
}

function passThrough(
  transaction: MonitoringTransaction,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R04'>,
): RuleEvidence {
  const start = transaction.postedAtMs - params.windowHours * HOUR_MS;
  const outflows: string[] = [];
  let outflowPaise = 0;
  let evidence: PassThroughEvidence | null = null;

  // Going backward keeps a running total of the debits following each candidate credit.
  for (const item of history.toReversed()) {
    if (item.postedAtMs <= start) break;
    if (item.direction === 'OUT') {
      outflowPaise += item.amountPaise;
      assertPaise(outflowPaise);
      outflows.push(item.id);
    }
    if (item.direction !== 'IN' || item.payroll || item.amountPaise < params.minCreditPaise)
      continue;
    const matched =
      BigInt(outflowPaise) * 100n >= BigInt(item.amountPaise) * BigInt(params.minOutflowPercent);
    if (matched || !evidence) {
      evidence = { credit: item, outflowCount: outflows.length, outflowPaise, matched };
    }
    if (matched) break;
  }

  if (!evidence) {
    return {
      matched: false,
      observed: { reason: 'NO_QUALIFYING_CREDIT' },
      threshold: params,
      contributingTxnIds: [],
    };
  }
  return {
    matched: evidence.matched,
    observed: {
      creditPaise: evidence.credit.amountPaise,
      outflowPaise: evidence.outflowPaise,
      outflowPercent: (100 * evidence.outflowPaise) / evidence.credit.amountPaise,
      elapsedMinutes: (transaction.postedAtMs - evidence.credit.postedAtMs) / MINUTE_MS,
    },
    threshold: params,
    contributingTxnIds: [evidence.credit.id, ...outflows.slice(0, evidence.outflowCount).reverse()],
  };
}

function dormantReactivation(
  transaction: MonitoringTransaction,
  customer: MonitoringCustomer,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R05'>,
): RuleEvidence {
  const previous = history.findLast(
    (item) => item.sequence < transaction.sequence && item.customerInitiated,
  );
  const lastActivity = previous?.postedAtMs ?? customer.accountOpenedAtMs;
  const idleDays = Math.floor((transaction.postedAtMs - lastActivity) / DAY_MS);
  return {
    matched: idleDays >= params.idleDays && transaction.amountPaise >= params.minAmountPaise,
    observed: { idleDays, amountPaise: transaction.amountPaise, lastActivityAtMs: lastActivity },
    threshold: params,
    contributingTxnIds: previous ? [previous.id, transaction.id] : [transaction.id],
  };
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle]!;
  return sorted.length % 2 === 1 ? upper : (sorted[middle - 1]! + upper) / 2;
}

function baselineDeviation(
  transaction: MonitoringTransaction,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R06'>,
): RuleEvidence {
  const today = istDay(transaction.postedAtMs);
  const earliestDay = today - params.windowDays;
  const previousDailyOutflow = new Map<number, number>();
  const evidenceIds: string[] = [];
  let todayPaise = 0;
  for (const item of history) {
    if (item.direction !== 'OUT') continue;
    const day = istDay(item.postedAtMs);
    if (day < earliestDay) continue;
    evidenceIds.push(item.id);
    if (day === today) {
      todayPaise += item.amountPaise;
      assertPaise(todayPaise);
    } else {
      const dailyTotal = (previousDailyOutflow.get(day) ?? 0) + item.amountPaise;
      assertPaise(dailyTotal);
      previousDailyOutflow.set(day, dailyTotal);
    }
  }
  const activeDays = previousDailyOutflow.size;
  if (activeDays < params.minimumActiveDays) {
    return {
      matched: false,
      observed: { todayPaise, activeDays, reason: 'INSUFFICIENT_HISTORY' },
      threshold: params,
      contributingTxnIds: evidenceIds,
    };
  }
  const dailyOutflows = [...previousDailyOutflow.values()];
  const medianPaise = median(dailyOutflows);
  const medianDeviationPaise = median(
    dailyOutflows.map((amount) => Math.abs(amount - medianPaise)),
  );
  const scale = 1.4826 * Math.max(medianDeviationPaise, 0.1 * medianPaise, 100_000);
  const deviation = (todayPaise - medianPaise) / scale;
  return {
    matched: deviation >= params.minDeviation && todayPaise >= params.minOutflowPaise,
    observed: { todayPaise, medianPaise: Math.round(medianPaise), deviation, activeDays },
    threshold: params,
    contributingTxnIds: evidenceIds,
  };
}

function profileMismatch(
  transaction: MonitoringTransaction,
  customer: MonitoringCustomer,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R07'>,
): RuleEvidence {
  const start = transaction.postedAtMs - params.windowDays * DAY_MS;
  const credits = history.filter((item) => item.postedAtMs > start && item.direction === 'IN');
  const creditsPaise = totalAmounts(credits);
  const declaredPaise = customer.declaredMonthlyTurnoverPaise;
  const ratio = declaredPaise && declaredPaise > 0 ? creditsPaise / declaredPaise : null;
  const aboveMultiple =
    declaredPaise !== null &&
    BigInt(creditsPaise) > BigInt(declaredPaise) * BigInt(params.turnoverMultiplier);
  return {
    matched: aboveMultiple && creditsPaise >= params.minCreditsPaise,
    observed: {
      declaredMonthlyTurnoverPaise: declaredPaise,
      creditsPaise,
      ratio,
      ...(declaredPaise === null ? { reason: 'MISSING_DECLARATION' } : {}),
    },
    threshold: params,
    contributingTxnIds: credits.map((item) => item.id),
  };
}

function fanInOrOut(
  transaction: MonitoringTransaction,
  history: readonly MonitoringTransaction[],
  params: RuleParameters<'R08'>,
): RuleEvidence {
  const start = transaction.postedAtMs - params.windowHours * HOUR_MS;
  const movements = history.filter(
    (item) =>
      item.postedAtMs > start && item.direction === transaction.direction && item.counterpartyId,
  );
  const counterparties = [
    ...new Set(movements.flatMap((item) => item.counterpartyId ?? [])),
  ].sort();
  return {
    matched: counterparties.length >= params.minCounterparties,
    observed: {
      counterparties,
      distinctCount: counterparties.length,
      totalPaise: totalAmounts(movements),
      direction: transaction.direction,
    },
    threshold: params,
    contributingTxnIds: movements.map((item) => item.id),
  };
}

function circularFlow(
  transaction: MonitoringTransaction & { sourceAccountId: string; targetAccountId: string },
  network: MonitoringNetwork | undefined,
  params: RuleParameters<'R09'>,
): RuleEvidence {
  if (!network) {
    return {
      matched: false,
      observed: { reason: 'NETWORK_HISTORY_UNAVAILABLE', truncated: false },
      threshold: params,
      contributingTxnIds: [],
    };
  }
  const { path, truncated } = findTransferCycle(transaction, network, params);
  return {
    matched: path.length > 0,
    observed: {
      hops: path.length,
      accountPath: path.flatMap((edge, i) =>
        i === 0 ? [edge.sourceAccountId, edge.targetAccountId] : [edge.targetAccountId],
      ),
      amountsPaise: path.map((edge) => edge.amountPaise),
      postedTimesMs: path.map((edge) => edge.postedAtMs),
      truncated,
    },
    threshold: params,
    contributingTxnIds: path.map((edge) => edge.id),
  };
}

function evaluateRule(
  rule: RuleVersion,
  transaction: MonitoringTransaction,
  customer: MonitoringCustomer,
  history: readonly MonitoringTransaction[],
  network: MonitoringNetwork | undefined,
): RuleEvidence | null {
  switch (rule.code) {
    case 'R01':
      return transaction.customerInitiated
        ? highValue(transaction, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R02':
      return transaction.customerInitiated
        ? highFrequency(transaction, history, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R03':
      return transaction.customerInitiated
        ? structuring(transaction, history, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R04':
      return transaction.direction === 'OUT'
        ? passThrough(transaction, history, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R05':
      return transaction.customerInitiated
        ? dormantReactivation(
            transaction,
            customer,
            history,
            validateRuleParameters(rule.code, rule.params),
          )
        : null;
    case 'R06':
      return transaction.direction === 'OUT'
        ? baselineDeviation(transaction, history, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R07':
      return profileMismatch(
        transaction,
        customer,
        history,
        validateRuleParameters(rule.code, rule.params),
      );
    case 'R08':
      return transaction.direction !== 'BOTH' && transaction.counterpartyId
        ? fanInOrOut(transaction, history, validateRuleParameters(rule.code, rule.params))
        : null;
    case 'R09': {
      const { sourceAccountId, targetAccountId } = transaction;
      return transaction.type === 'TRANSFER' &&
        transaction.customerInitiated &&
        transaction.direction !== 'IN' &&
        sourceAccountId &&
        targetAccountId
        ? circularFlow(
            { ...transaction, sourceAccountId, targetAccountId },
            network,
            validateRuleParameters(rule.code, rule.params),
          )
        : null;
    }
  }
}

const customerContextPoints: Record<CustomerRiskRating, number> = { LOW: 0, MEDIUM: 10, HIGH: 20 };

function scoreBand(score: number): RiskLevel {
  if (score <= 30) return 'LOW';
  if (score <= 60) return 'MEDIUM';
  return score <= 80 ? 'HIGH' : 'CRITICAL';
}

export function scoreRuleResults(
  results: readonly Pick<RuleResult, 'matched' | 'points' | 'floor' | 'policy'>[],
  risk: CustomerRiskRating,
): ScoringResult {
  const matched = results.filter((result) => result.matched);
  const contextPoints = matched.length > 0 ? customerContextPoints[risk] : 0;
  const rawPoints = matched.reduce((sum, rule) => sum + rule.points, contextPoints);
  const score = Math.min(100, rawPoints);
  const band = scoreBand(score);
  const highestFloorIndex = Math.max(
    -1,
    ...matched.map((result) => (result.floor ? RISK_LEVELS.indexOf(result.floor) : -1)),
  );
  const floor = RISK_LEVELS[highestFloorIndex] ?? null;
  const level = floor && highestFloorIndex > RISK_LEVELS.indexOf(band) ? floor : band;
  const alertRequired = score >= 61 || matched.some((result) => result.policy === 'ALWAYS');
  return { rawPoints, score, contextPoints, floor, level, alertRequired };
}

export function evaluateTransaction(
  transaction: MonitoringTransaction,
  customer: MonitoringCustomer,
  rules: readonly RuleVersion[],
  history: readonly MonitoringTransaction[],
  network?: MonitoringNetwork,
): TransactionEvaluation {
  const previous = history.filter(
    (item) =>
      item.sequence < transaction.sequence &&
      item.postedAtMs <= transaction.postedAtMs &&
      item.id !== transaction.id,
  );
  const ordered = [...new Map(previous.map((item) => [item.id, item])).values(), transaction].sort(
    (a, b) => a.postedAtMs - b.postedAtMs || a.sequence - b.sequence,
  );
  const results: RuleResult[] = [];
  for (const rule of rules.toSorted((a, b) => a.code.localeCompare(b.code))) {
    if (!rule.enabled) continue;
    if (!Number.isInteger(rule.points) || rule.points < 0 || rule.points > 100) {
      throw new RangeError(`Invalid points for ${rule.code}.`);
    }
    const evidence = evaluateRule(rule, transaction, customer, ordered, network);
    if (!evidence) continue;
    results.push({
      code: rule.code,
      versionId: rule.versionId,
      version: rule.version,
      points: evidence.matched ? rule.points : 0,
      floor: rule.floor,
      policy: rule.policy,
      ...evidence,
    });
  }
  return { ...scoreRuleResults(results, customer.risk), results };
}
