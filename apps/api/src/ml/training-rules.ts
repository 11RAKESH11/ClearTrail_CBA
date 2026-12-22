import {
  calculateCustomerRisk,
  evaluateTransaction,
  istDay,
  RULE_CATALOGUE,
  type RuleVersion,
} from '@cleartrail/core';
import { isoDay } from './daily-features';
import { trainingHistories, type TrainingHistory } from './training-features';

const DAY_MS = 86_400_000;
/** The longest look-back of any rule is 90 days. */
const HISTORY_MS = 91 * DAY_MS;
/** The circular-flow rule follows transfers of at least this amount for seven days. */
const FLOW_MIN_PAISE = 5_000_000;
const FLOW_WINDOW_MS = 7 * DAY_MS;

/** Runs the nine rules, unchanged, over simulated data. One row per customer-day that matched. */
export function trainingRuleScores(input: TrainingHistory, fromDay: string) {
  const rules: RuleVersion[] = RULE_CATALOGUE.map((rule) => ({
    ...rule,
    versionId: rule.code,
    version: 1,
  }));
  const flows = input.transactions
    .filter(
      ({ source, target, amountPaise }) =>
        amountPaise >= FLOW_MIN_PAISE &&
        input.owners[source] &&
        input.owners[target] &&
        input.owners[source] !== input.owners[target],
    )
    .map(({ id, source, target, at, amountPaise }) => ({
      id,
      sourceAccountId: source,
      targetAccountId: target,
      postedAtMs: at,
      amountPaise,
    }));
  const days = new Map<
    string,
    { customer_id: string; day: string; score: number; alert: number }
  >();
  for (const [customerId, history] of trainingHistories(input)) {
    const profile = input.profiles[customerId]!;
    let oldest = 0;
    for (const [index, posting] of history.entries()) {
      const day = isoDay(istDay(posting.postedAtMs));
      if (day < fromDay) continue;
      while (history[oldest]!.postedAtMs < posting.postedAtMs - HISTORY_MS) oldest += 1;
      // Always keep the previous posting: the dormancy rule measures the gap since it.
      const recent = history.slice(Math.max(0, Math.min(oldest, index - 1)), index);
      const { rating } = calculateCustomerRisk({
        occupationCode: profile.occupation,
        accountOpenedAtMs: profile.accountOpenedAt,
        declaredMonthlyTurnoverPaise: profile.declaredMonthlyTurnoverPaise,
        asOfMs: posting.postedAtMs,
      });
      const edges =
        posting.amountPaise < FLOW_MIN_PAISE
          ? []
          : flows.filter(
              ({ postedAtMs }) =>
                postedAtMs > posting.postedAtMs - FLOW_WINDOW_MS && postedAtMs < posting.postedAtMs,
            );
      const { score, alertRequired } = evaluateTransaction(
        posting,
        {
          risk: rating,
          declaredMonthlyTurnoverPaise: profile.declaredMonthlyTurnoverPaise,
          accountOpenedAtMs: profile.accountOpenedAt,
        },
        rules,
        recent,
        { edges },
      );
      if (!score) continue;
      const key = `${customerId} ${day}`;
      const saved = days.get(key) ?? { customer_id: customerId, day, score: 0, alert: 0 };
      saved.score = Math.max(saved.score, score);
      saved.alert = Math.max(saved.alert, Number(alertRequired));
      days.set(key, saved);
    }
  }
  return [...days.values()];
}
