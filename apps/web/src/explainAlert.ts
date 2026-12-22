import { formatPaise, type TransactionType } from '@cleartrail/core';
import type { AlertDetail, AlertRuleResult } from './api/alerts';

export interface RuleExplanation {
  code: string;
  name: string;
  text: string;
  /** How many of the alert's transactions matched the rule. */
  matches: number;
  /** When the transaction the figures come from was posted. */
  postedAt: string;
}

const TRANSACTION_WORDS: Partial<Record<TransactionType, string>> = {
  DEPOSIT: 'cash deposit',
  WITHDRAWAL: 'cash withdrawal',
  TRANSFER: 'transfer',
  PAYMENT: 'payment',
};

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function duration(minutes: number) {
  const whole = Math.round(minutes);
  if (whole < 1) return 'less than a minute';
  if (whole >= 2_880) return plural(Math.round(whole / 1_440), 'day');
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return [hours && plural(hours, 'hour'), rest && plural(rest, 'minute')].filter(Boolean).join(' ');
}

/**
 * Says in one or two plain sentences why a matched rule fired, using the figures stored with the
 * alert. Falls back to the rule's own description when a figure it needs is missing.
 */
export function explainRule(
  rule: Pick<AlertRuleResult, 'code' | 'description' | 'observed' | 'threshold'>,
  transactionType: TransactionType,
): string {
  let complete = true;
  const read = (source: Record<string, unknown>, key: string) => {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    complete = false;
    return 0;
  };
  const seen = (key: string) => read(rule.observed, key);
  const limit = (key: string) => read(rule.threshold, key);
  const rupees = (paise: number) => formatPaise(Math.round(paise)).replace(/\.00$/, '');
  const transaction = TRANSACTION_WORDS[transactionType] ?? 'transaction';

  function describe(): string {
    switch (rule.code) {
      case 'R01':
        return `A ${transaction} of ${rupees(seen('amountPaise'))} is above the ${rupees(limit('amountThresholdPaise'))} limit.`;
      case 'R02':
        return `The customer made ${plural(seen('count'), 'transaction')} within ${duration(limit('windowMinutes'))}. The limit is ${limit('countThreshold')}.`;
      case 'R03': {
        const word =
          TRANSACTION_WORDS[rule.observed.direction as TransactionType] ?? 'outgoing payment';
        return `The customer made ${plural(seen('count'), word)} of between ${rupees(limit('minAmountPaise'))} and ${rupees(limit('maxAmountPaise'))} within ${plural(limit('windowDays'), 'day')}, ${rupees(seen('totalPaise'))} in total. A large sum may have been split to stay under a limit.`;
      }
      case 'R04':
        return `${rupees(seen('creditPaise'))} came in, and ${rupees(seen('outflowPaise'))} went out again within ${duration(seen('elapsedMinutes'))}. The account may only be passing money along.`;
      case 'R05':
        return `A ${transaction} of ${rupees(seen('amountPaise'))} came after ${plural(seen('idleDays'), 'day')} without any activity by the customer.`;
      case 'R06':
        return `${rupees(seen('todayPaise'))} went out in one day. On a usual day it is about ${rupees(Math.round(seen('medianPaise') / 100) * 100)}.`;
      case 'R07': {
        const credits = `${rupees(seen('creditsPaise'))} came in within ${plural(limit('windowDays'), 'day')}`;
        const declared = seen('declaredMonthlyTurnoverPaise');
        if (declared === 0) return `${credits}, but the customer declared no monthly turnover.`;
        const ratio = Number(seen('ratio').toFixed(1));
        return `${credits}. That is ${ratio} times the ${rupees(declared)} a month the customer declared.`;
      }
      case 'R08': {
        const accounts = plural(seen('distinctCount'), 'different account');
        const within = `within ${duration(limit('windowHours') * 60)}, ${rupees(seen('totalPaise'))} in total.`;
        return rule.observed.direction === 'IN'
          ? `The customer received money from ${accounts} ${within}`
          : `The customer sent money to ${accounts} ${within}`;
      }
      case 'R09': {
        const amounts = rule.observed.amountsPaise;
        const times = rule.observed.postedTimesMs;
        if (!Array.isArray(amounts) || !Array.isArray(times) || amounts.length < 2) {
          complete = false;
          return '';
        }
        const ends = {
          sent: amounts[0] as unknown,
          returned: amounts.at(-1) as unknown,
          minutes: (Number(times.at(-1)) - Number(times[0])) / 60_000,
        };
        return `${rupees(read(ends, 'sent'))} left one account, passed through ${plural(amounts.length - 1, 'other')} and came back as ${rupees(read(ends, 'returned'))}, ${duration(read(ends, 'minutes'))} later.`;
      }
      default:
        return rule.description;
    }
  }

  const text = describe();
  return complete ? text : rule.description;
}

/** One explanation per matched rule, strongest first, using that rule's most recent match. */
export function explainAlert({
  evaluations,
  results,
}: Pick<AlertDetail, 'evaluations' | 'results'>): RuleExplanation[] {
  const newestFirst = evaluations.toSorted(
    (a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime(),
  );
  const matches = newestFirst.flatMap((evaluation) =>
    results
      .filter((rule) => rule.matched && rule.evaluationId === evaluation.id)
      .map((rule) => ({ rule, evaluation })),
  );
  return [...new Set(matches.map(({ rule }) => rule.code))]
    .map((code) => {
      const all = matches.filter(({ rule }) => rule.code === code);
      return { latest: all[0]!, count: all.length };
    })
    .sort(
      (a, b) =>
        b.latest.rule.points - a.latest.rule.points ||
        a.latest.rule.code.localeCompare(b.latest.rule.code),
    )
    .map(({ latest: { rule, evaluation }, count }) => ({
      code: rule.code,
      name: rule.name,
      text: explainRule(rule, evaluation.transactionType),
      matches: count,
      postedAt: evaluation.postedAt,
    }));
}
