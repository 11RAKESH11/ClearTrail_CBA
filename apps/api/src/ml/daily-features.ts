import { istDay, type MonitoringTransaction } from '@cleartrail/core';

/** Change this whenever a calculation below changes, so old and new rows are never mixed. */
export const FEATURE_VERSION = 'daily-1';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const IST_OFFSET_MS = 330 * MINUTE_MS;
const USUAL_WINDOW_DAYS = 90;
const MIN_USUAL_DAYS = 5;

/**
 * Facts about one customer on one active day (India time). Each uses only that day and earlier
 * days, never later ones. Rule results, labels and customer names are not included.
 */
export interface DailyFeatures {
  /** Days since 1 January 1970 in India time. */
  day: number;
  /** The customer's last posting included in this row. */
  throughSequence: number;
  postings: number;
  moneyInPaise: number;
  moneyOutPaise: number;
  cashInPaise: number;
  largestPaise: number;
  senders: number;
  receivers: number;
  /** People or accounts this customer had never dealt with before. */
  newCounterparties: number;
  /** Postings between 10 pm and 6 am. */
  nightPostings: number;
  /** The most postings within any ten minutes of the day. */
  busiestTenMinutes: number;
  /** Days since the previous posting, or since the account was opened. */
  idleDays: number;
  /** Money out as a share of the money available that day. */
  shareSpent: number;
  /** How much of the last three days' incoming money has already left, from 0 to 1. */
  passThrough3d: number;
  counterparties3d: number;
  moneyIn7dPaise: number;
  moneyOut7dPaise: number;
  cashDeposits7d: number;
  /** Money in over 30 days divided by the declared monthly turnover. Empty if none declared. */
  in30dToDeclared: number | null;
  /** Today's total divided by the usual active day. Empty until there are five earlier days. */
  inToUsual: number | null;
  outToUsual: number | null;
}

export interface FeatureCustomer {
  declaredMonthlyTurnoverPaise: number;
  accountOpenedAtMs: number;
  /** Money the bank gave back to this customer, or took back from them (below zero). */
  refunds?: { postedAtMs: number; paise: number }[];
}

interface DayTotals {
  day: number;
  in: number;
  out: number;
  deposits: number;
  counterparties: Set<string>;
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function busiest(times: number[], windowMs: number) {
  let first = 0;
  let most = 0;
  for (const [last, time] of times.entries()) {
    while (time - times[first]! >= windowMs) first += 1;
    most = Math.max(most, last - first + 1);
  }
  return most;
}

/** Builds one row per active day from a customer's complete history, in posting order. */
export function buildDailyFeatures(
  history: readonly MonitoringTransaction[],
  customer: FeatureCustomer,
): DailyFeatures[] {
  const byDay = new Map<number, MonitoringTransaction[]>();
  for (const posting of history) {
    const day = istDay(posting.postedAtMs);
    const postings = byDay.get(day);
    if (postings) postings.push(posting);
    else byDay.set(day, [posting]);
  }

  const rows: DailyFeatures[] = [];
  const earlier: DayTotals[] = [];
  const known = new Set<string>();
  let previousDay = istDay(customer.accountOpenedAtMs);
  let balance = 0;

  for (const [day, postings] of [...byDay].sort(([a], [b]) => a - b)) {
    const incoming = postings.filter((posting) => posting.direction === 'IN');
    const outgoing = postings.filter((posting) => posting.direction === 'OUT');
    const parties = (list: MonitoringTransaction[]) =>
      new Set(list.flatMap((posting) => posting.counterpartyId ?? []));
    const deposits = incoming.filter((posting) => posting.type === 'DEPOSIT');
    const senders = parties(incoming);
    const receivers = parties(outgoing);
    const today: DayTotals = {
      day,
      in: sum(incoming.map((posting) => posting.amountPaise)),
      out: sum(outgoing.map((posting) => posting.amountPaise)),
      deposits: deposits.length,
      counterparties: new Set([...senders, ...receivers]),
    };
    /** The usual amount on earlier days when money moved in this direction. */
    const ratioToUsual = (direction: 'in' | 'out') => {
      const usual = earlier
        .filter((item) => item.day >= day - USUAL_WINDOW_DAYS && item[direction] > 0)
        .map((item) => item[direction]);
      return usual.length < MIN_USUAL_DAYS ? null : today[direction] / median(usual);
    };
    const lastDays = (days: number) => [
      ...earlier.slice(-days).filter((item) => item.day > day - days),
      today,
    ];
    const threeDays = lastDays(3);
    const sevenDays = lastDays(7);
    const in3d = sum(threeDays.map((item) => item.in));
    const out3d = sum(threeDays.map((item) => item.out));
    // A refund is the bank's doing, so it is no activity, but it changes what there is to spend.
    // What was given back could be spent from then on. What was taken back was there until then.
    const lastPostedAtMs = Math.max(...postings.map((posting) => posting.postedAtMs));
    const refunded = (customer.refunds ?? []).filter(({ postedAtMs, paise }) =>
      paise > 0 ? postedAtMs < lastPostedAtMs : istDay(postedAtMs) < day,
    );
    const available = balance + sum(refunded.map(({ paise }) => paise)) + today.in;
    const declared = customer.declaredMonthlyTurnoverPaise;

    rows.push({
      day,
      throughSequence: Math.max(...postings.map((posting) => posting.sequence)),
      postings: postings.length,
      moneyInPaise: today.in,
      moneyOutPaise: today.out,
      cashInPaise: sum(deposits.map((posting) => posting.amountPaise)),
      largestPaise: Math.max(...postings.map((posting) => posting.amountPaise)),
      senders: senders.size,
      receivers: receivers.size,
      newCounterparties: [...today.counterparties].filter((party) => !known.has(party)).length,
      nightPostings: postings.filter(({ postedAtMs }) => {
        const hour = Math.floor(((postedAtMs + IST_OFFSET_MS) % DAY_MS) / (60 * MINUTE_MS));
        return hour >= 22 || hour < 6;
      }).length,
      busiestTenMinutes: busiest(
        postings.map((posting) => posting.postedAtMs).sort((a, b) => a - b),
        10 * MINUTE_MS,
      ),
      idleDays: Math.max(0, day - previousDay),
      shareSpent: available > 0 ? today.out / available : 0,
      passThrough3d: in3d ? Math.min(in3d, out3d) / in3d : 0,
      counterparties3d: new Set(threeDays.flatMap((item) => [...item.counterparties])).size,
      moneyIn7dPaise: sum(sevenDays.map((item) => item.in)),
      moneyOut7dPaise: sum(sevenDays.map((item) => item.out)),
      cashDeposits7d: sum(sevenDays.map((item) => item.deposits)),
      in30dToDeclared: declared > 0 ? sum(lastDays(30).map((item) => item.in)) / declared : null,
      inToUsual: ratioToUsual('in'),
      outToUsual: ratioToUsual('out'),
    });

    balance += today.in - today.out;
    for (const party of today.counterparties) known.add(party);
    earlier.push(today);
    previousDay = day;
  }
  return rows;
}

export function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}
