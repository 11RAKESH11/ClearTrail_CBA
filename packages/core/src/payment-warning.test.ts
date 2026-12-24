import { describe, expect, it } from 'vitest';
import {
  findUnusualPayment,
  PAYMENT_WARNING_ANSWERS,
  PAYMENT_WARNING_STATEMENTS,
  type SentPayment,
} from './payment-warning';

const NOW = Date.UTC(2026, 11, 24);
const DAY = 86_400_000;
const sent = (
  payee: string,
  rupees: number,
  daysAgo: number,
  more: Partial<SentPayment> = {},
): SentPayment => ({ payee, amountPaise: rupees * 100, atMs: NOW - daysAgo * DAY, ...more });

/** Checks a payment to "ravi" by somebody who earns ₹60,000 a month. */
const check = (rupees: number, earlier: SentPayment[] = [], monthlyIncome = 60_000) =>
  findUnusualPayment(sent('ravi', rupees, 0), {
    monthlyIncomePaise: monthlyIncome * 100,
    earlier,
  });

describe('a new payee', () => {
  it('is questioned from ₹10,000', () => {
    expect(check(9_999)).toBeNull();
    expect(check(10_000)).toEqual({
      reason: 'NEW_PAYEE',
      recentPaise: 0,
      usualPaise: null,
      largestPaise: null,
    });
  });

  it.each([
    { income: 0, limit: 2_000 },
    { income: 6_000, limit: 2_000 },
    { income: 18_000, limit: 4_500 },
    { income: 40_000, limit: 10_000 },
    { income: 900_000, limit: 10_000 },
  ])('is questioned from ₹$limit when the income is ₹$income', ({ income, limit }) => {
    expect(check(limit - 1, [], income)).toBeNull();
    expect(check(limit, [], income)).not.toBeNull();
  });

  it('gets its payments added up, so splitting an amount does not hide it', () => {
    const earlier = [sent('ravi', 4_000, 2), sent('ravi', 3_500, 1), sent('mina', 9_000, 1)];
    expect(check(2_499, earlier)).toBeNull();
    expect(check(2_500, earlier)).toMatchObject({ reason: 'NEW_PAYEE', recentPaise: 7_500_00 });
  });

  it('stays new after a large first payment, so the next one is questioned as well', () => {
    expect(check(500, [sent('ravi', 50_000, 1)])).toMatchObject({ reason: 'NEW_PAYEE' });
  });
});

describe('a payee the customer knows', () => {
  it('counts as known from 7 days after the first payment', () => {
    expect(check(30_000, [sent('ravi', 30_000, 6.9)])).toMatchObject({ reason: 'NEW_PAYEE' });
    expect(check(30_000, [sent('ravi', 30_000, 7)])).toBeNull();
  });

  it('is questioned from ten times the most they ever got', () => {
    const earlier = [sent('ravi', 1_200, 200), sent('ravi', 2_000, 30)];
    expect(check(19_999, earlier)).toBeNull();
    expect(check(20_000, earlier)).toMatchObject({ reason: 'MUCH_MORE', usualPaise: 2_000_00 });
  });

  it('is not questioned about small amounts, however much more they are', () => {
    expect(check(9_999, [sent('ravi', 100, 30)])).toBeNull();
    expect(check(10_000, [sent('ravi', 100, 30)])).toMatchObject({ reason: 'MUCH_MORE' });
  });

  it('is questioned when a scammer asks for a little first and waits', () => {
    const earlier = [sent('ravi', 500, 10), sent('ravi', 25_000, 1)];
    // Yesterday's ₹25,000 does not make today's ₹25,000 look usual.
    expect(check(25_000, earlier)).toEqual({
      reason: 'MUCH_MORE',
      recentPaise: 25_000_00,
      usualPaise: 500_00,
      largestPaise: 25_000_00,
    });
  });

  it('is left alone when payments are regular, even every day', () => {
    const daily = Array.from({ length: 60 }, (_, i) => sent('ravi', 15_000, i + 1));
    expect(check(15_000, daily)).toBeNull();
  });
});

describe('a payee the customer reported', () => {
  it('is questioned whatever the amount, and for as long as it takes', () => {
    const earlier = [sent('ravi', 800, 300, { reported: true }), sent('ravi', 900, 20)];
    expect(check(1, earlier)).toMatchObject({ reason: 'REPORTED_PAYEE' });
  });

  it('does not make a large payment look usual to the customer', () => {
    const earlier = [sent('mina', 90_000, 5, { reported: true }), sent('asha', 3_000, 5)];
    expect(check(12_000, earlier)).toMatchObject({
      reason: 'NEW_PAYEE',
      largestPaise: 3_000_00,
    });
  });
});

it('compares with the largest payment of the last 90 days, to anybody', () => {
  const earlier = [sent('mina', 80_000, 91), sent('mina', 18_500, 89), sent('asha', 700, 3)];
  expect(check(75_000, earlier)).toMatchObject({ largestPaise: 18_500_00 });
});

it('has a statement for every answer, the last one for none of them', () => {
  expect(Object.keys(PAYMENT_WARNING_STATEMENTS)).toEqual([...PAYMENT_WARNING_ANSWERS]);
  expect(PAYMENT_WARNING_ANSWERS.at(-1)).toBe('NONE');
});
