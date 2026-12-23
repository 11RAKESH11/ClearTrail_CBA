import type { MonitoringTransaction } from '@cleartrail/core';
import { describe, expect, it } from 'vitest';
import { buildDailyFeatures, isoDay } from '../src/ml/daily-features';
import { generateTrainingData, TRAINING_START } from '../src/ml/training-data';
import { toCsv, trainingFeatures, type TrainingHistory } from '../src/ml/training-features';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Midnight in India on 1 January 2026. */
const START = TRAINING_START;
const profile = { declaredMonthlyTurnoverPaise: 100_000, accountOpenedAtMs: START - 10 * DAY };

type Posting = [atMs: number, direction: 'IN' | 'OUT' | 'BOTH', amount: number, party?: string];

function history(...postings: Posting[]): MonitoringTransaction[] {
  return postings.map(([atMs, direction, amountPaise, counterpartyId], index) => ({
    id: `t${index + 1}`,
    sequence: index + 1,
    postedAtMs: START + atMs,
    amountPaise,
    type:
      counterpartyId || direction === 'BOTH'
        ? 'TRANSFER'
        : direction === 'IN'
          ? 'DEPOSIT'
          : 'WITHDRAWAL',
    direction,
    customerInitiated: true,
    payroll: false,
    ...(counterpartyId ? { counterpartyId } : {}),
  }));
}

describe('daily facts', () => {
  it('calculates every fact for a worked example', () => {
    const rows = buildDailyFeatures(
      history(
        [12 * HOUR, 'IN', 50_000],
        [2 * DAY + 10 * HOUR, 'IN', 30_000, 'asha'],
        [2 * DAY + 10 * HOUR + 60_000, 'OUT', 20_000, 'ravi'],
        [2 * DAY + 10 * HOUR + 120_000, 'OUT', 20_000, 'meena'],
        [2 * DAY + 23 * HOUR, 'BOTH', 5_000],
      ),
      profile,
    );
    expect(rows).toEqual([
      expect.objectContaining({ postings: 1, cashInPaise: 50_000, idleDays: 10, shareSpent: 0 }),
      {
        day: rows[0]!.day + 2,
        throughSequence: 5,
        postings: 4,
        moneyInPaise: 30_000,
        moneyOutPaise: 40_000,
        cashInPaise: 0,
        largestPaise: 30_000,
        senders: 1,
        receivers: 2,
        newCounterparties: 3,
        nightPostings: 1,
        busiestTenMinutes: 3,
        idleDays: 2,
        shareSpent: 0.5,
        passThrough3d: 0.5,
        counterparties3d: 3,
        moneyIn7dPaise: 80_000,
        moneyOut7dPaise: 40_000,
        cashDeposits7d: 1,
        in30dToDeclared: 0.8,
        inToUsual: null,
        outToUsual: null,
      },
    ]);
    expect(isoDay(rows[0]!.day)).toBe('2026-01-01');
  });

  it('starts a new day at midnight in India', () => {
    const rows = buildDailyFeatures(history([DAY - 1, 'IN', 100], [DAY, 'IN', 100]), profile);
    expect(rows.map((row) => isoDay(row.day))).toEqual(['2026-01-01', '2026-01-02']);
  });

  it('counts night postings from 10 pm up to 6 am', () => {
    const at = (hours: number): Posting => [hours * HOUR, 'IN', 100];
    const [row] = buildDailyFeatures(history(at(5.99), at(6), at(21.99), at(22)), profile);
    expect(row!.nightPostings).toBe(2);
  });

  it('compares with the usual day only after five earlier days', () => {
    const postings = [100, 200, 300, 400, 500, 900].map((amount, day): Posting => [
      day * DAY,
      'IN',
      amount,
    ]);
    const rows = buildDailyFeatures(history(...postings), profile);
    expect(rows.map((row) => row.inToUsual)).toEqual([null, null, null, null, null, 3]);
    expect(rows.at(-1)!.outToUsual).toBeNull();
  });

  it('drops days that fall outside each window', () => {
    const rows = buildDailyFeatures(
      history([0, 'IN', 100], [3 * DAY, 'IN', 10], [7 * DAY, 'IN', 1]),
      profile,
    );
    expect(rows.map((row) => row.moneyIn7dPaise)).toEqual([100, 110, 11]);
  });

  it('adds a refund to what there is to spend, without counting it as activity', () => {
    const shares = (paise: number, refundedAtMs: number) =>
      buildDailyFeatures(
        history(
          [10 * HOUR, 'IN', 100],
          [12 * HOUR, 'OUT', 60, 'farhan'],
          [DAY + 12 * HOUR, 'OUT', 40, 'ravi'],
        ),
        { ...profile, refunds: [{ postedAtMs: START + refundedAtMs, paise }] },
      ).map(({ postings, moneyInPaise, moneyOutPaise, shareSpent }) => {
        expect([postings, moneyInPaise, moneyOutPaise]).toEqual(
          moneyInPaise ? [2, 100, 60] : [1, 0, 40],
        );
        return shareSpent;
      });
    // 40 was left after the first day. A refund of 60 makes that 100.
    expect(shares(60, 20 * HOUR)).toEqual([0.6, 0.4]);
    expect(shares(60, DAY + 11 * HOUR)).toEqual([0.6, 0.4]);
    // Nothing was paid after it on that day, so nobody could have spent it.
    expect(shares(60, DAY + 13 * HOUR)).toEqual([0.6, 1]);
    // Money the bank took back was there to spend until then, and is gone the next day.
    expect(shares(-20, 11 * HOUR)).toEqual([0.6, 2]);
  });

  it('leaves the declared ratio empty when nothing was declared', () => {
    const [row] = buildDailyFeatures(history([0, 'IN', 100]), {
      ...profile,
      declaredMonthlyTurnoverPaise: 0,
    });
    expect(row!.in30dToDeclared).toBeNull();
  });
});

describe('training facts', () => {
  const { customers, transactions } = generateTrainingData({
    seed: 'features-test',
    customers: 60,
    instances: 1,
  });
  const input: TrainingHistory = {
    generatorVersion: 'ml-1.0',
    owners: Object.fromEntries(
      customers.flatMap(({ id, accounts }) => accounts.map((account) => [account, id])),
    ),
    profiles: Object.fromEntries(customers.map((customer) => [customer.id, customer])),
    transactions,
  };
  const rows = trainingFeatures(input);

  it('never uses later days', () => {
    const cutoff = START + 90 * DAY;
    const known = trainingFeatures({
      ...input,
      transactions: transactions.filter((transaction) => transaction.at < cutoff),
    });
    const lastDay = isoDay(Math.floor((cutoff + 5.5 * HOUR) / DAY));
    expect(known.length).toBeGreaterThan(1000);
    expect(known).toEqual(rows.filter((row) => row.day < lastDay));
  });

  it('leaves out opening deposits and any answer or identity columns', () => {
    expect(rows.every((row) => row.day >= '2026-01-01')).toBe(true);
    const header = toCsv(rows).split('\n')[0]!;
    expect(header).toMatch(/^customer_id,day,through_seq,postings,/);
    expect(header).not.toMatch(/label|scenario|typology|rule|score|alert|name|occupation/);
  });

  it('refuses data from another generator', () => {
    expect(() => trainingFeatures({ ...input, generatorVersion: 'old' })).toThrow('ml-1.0');
  });
});
