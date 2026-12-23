import type { TransactionType } from '@cleartrail/core';
import { describe, expect, it } from 'vitest';
import { findRings, RING_FINDER_SETTINGS, type RingPayment } from '../src/ml/ring-finder';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const END = 90 * DAY;

/** A payment at a time in days. A name that is not a customer is cash or another bank. */
function pay(day: number, from: string, to: string, rupees: number): RingPayment {
  const customer = (name: string) => (name === 'cash' || name === 'outside' ? undefined : name);
  const type: TransactionType =
    from === 'cash'
      ? 'DEPOSIT'
      : to === 'cash'
        ? 'WITHDRAWAL'
        : to === 'outside'
          ? 'PAYMENT'
          : 'TRANSFER';
  return {
    id: `${day} ${from} ${to} ${rupees}`,
    at: day * DAY,
    amountPaise: rupees * 100,
    type,
    from: customer(from),
    to: customer(to),
  };
}

/** Forty customers who shop every second day, and now and then send a friend a small amount. */
const ordinary = Array.from({ length: 40 }, (_, i) => `c${i}`).flatMap((name, i) =>
  Array.from({ length: 45 }, (_, n) => [
    pay(n * 2 + i / 50, name, 'outside', 200 + ((n * 37 + i * 11) % 900)),
    ...(n % 9 === i % 9 ? [pay(n * 2 + 0.5, name, `c${(i + 7) % 40}`, 300 + n * 10)] : []),
  ]).flat(),
);
const chain = [
  pay(60, 'cash', 'asha', 100_000),
  pay(60.2, 'asha', 'bilal', 97_000),
  pay(60.5, 'bilal', 'chitra', 94_000),
  pay(60.9, 'chitra', 'outside', 91_000),
];
const members = (payments: RingPayment[], asOf = END) =>
  findRings(payments, asOf).map(({ memberIds }) => memberIds.toSorted());

describe('ring finder', () => {
  it('finds nothing in ordinary life', () => {
    expect(findRings(ordinary, END)).toEqual([]);
    expect(findRings([], END)).toEqual([]);
  });

  it('follows the same money from person to person', () => {
    const [group, ...others] = findRings([...ordinary, ...chain], END);
    expect(others).toEqual([]);
    expect(group!.memberIds).toEqual(['asha', 'bilal', 'chitra']);
    expect(group!.trails).toHaveLength(1);
    const [trail] = group!.trails;
    expect(trail).toMatchObject({ startedAt: 60 * DAY, endedAt: 60.9 * DAY });
    expect(trail!.handovers.map(({ received, passedOn }) => [received.id, passedOn.id])).toEqual([
      [chain[0]!.id, chain[1]!.id],
      [chain[1]!.id, chain[2]!.id],
      [chain[2]!.id, chain[3]!.id],
    ]);
  });

  it('joins trails that meet at the same person at about the same time', () => {
    const helpers = ['asha', 'bilal', 'chitra'];
    const collect = (gap: number) =>
      helpers.flatMap((helper, i) => [
        pay(50 + i * gap, 'cash', helper, 80_000 + i * 5_000),
        pay(50.3 + i * gap, helper, 'collector', 77_000 + i * 5_000),
      ]);
    expect(members([...ordinary, ...collect(1)])).toEqual([[...helpers, 'collector']]);
    // Twelve days apart, they are separate events with two people each.
    expect(members([...ordinary, ...collect(12)])).toEqual([]);
  });

  it('gives the same answer in any order, and changes nothing it is given', () => {
    const payments = [...ordinary, ...chain];
    const copy = structuredClone(payments);
    expect(findRings(payments.toReversed(), END)).toEqual(findRings(payments, END));
    expect(payments).toEqual(copy);
  });

  it('uses only what happened before the given time', () => {
    const payments = [...ordinary, ...chain];
    expect(members(payments, 60.3 * DAY)).toEqual([]);
    expect(findRings(payments, 61 * DAY)).toEqual(
      findRings(
        payments.filter(({ at }) => at < 61 * DAY),
        61 * DAY,
      ),
    );
  });

  it('does not count money that waits too long, shrinks too much or is salary', () => {
    const { longestWaitDays, leastPassedOn } = RING_FINDER_SETTINGS;
    const change = (index: number, changes: Partial<RingPayment>) =>
      chain.map((payment, i) => (i >= index ? { ...payment, ...changes } : payment));
    const late = chain.map((payment, i) => ({
      ...payment,
      at: payment.at + i * (longestWaitDays + 1) * DAY,
    }));
    expect(members([...ordinary, ...late], 200 * DAY)).toEqual([]);
    const shrinking = chain.map((payment, i) => ({
      ...payment,
      amountPaise: 10_000_000 * (leastPassedOn - 0.05) ** i,
    }));
    expect(members([...ordinary, ...shrinking])).toEqual([]);
    // Without the salary only the last two hand-overs are left.
    const salary = change(0, {}).map((payment, i) =>
      i === 0 ? { ...payment, type: 'TRANSFER' as const, payroll: true } : payment,
    );
    const [group] = findRings([...ordinary, ...salary], END);
    expect(group!.trails.flatMap(({ handovers }) => handovers)).toHaveLength(2);
  });

  it('weighs a hand-over by how often that person makes such a payment', () => {
    // Bilal already sends someone about this much every other day, so passing it on means little.
    const habit = Array.from({ length: 28 }, (_, n) =>
      pay(n * 2, 'bilal', n % 2 ? 'c3' : 'c4', 90_000 + n * 100),
    );
    const evidence = (payments: RingPayment[]) =>
      findRings(payments, END, { ...RING_FINDER_SETTINGS, handoverChance: 0.9, leastStrength: 0 })
        .flatMap(({ trails }) => trails.flatMap(({ handovers }) => handovers))
        .find(({ customerId, received }) => customerId === 'bilal' && received === chain[1])!
        .evidence;
    expect(evidence([...ordinary, ...chain])).toBeGreaterThan(
      evidence([...ordinary, ...habit, ...chain]) + 1,
    );
  });

  it('matches each payment once', () => {
    const payments = [
      ...ordinary,
      pay(60, 'asha', 'bilal', 100_000),
      pay(60.1, 'chitra', 'bilal', 99_000),
      pay(60.4, 'bilal', 'dev', 97_000),
    ];
    // One hand-over alone is too weak to show.
    expect(findRings(payments, END)).toEqual([]);
    const handovers = findRings(payments, END, {
      ...RING_FINDER_SETTINGS,
      leastStrength: 0,
    }).flatMap(({ trails }) => trails.flatMap((trail) => trail.handovers));
    expect(handovers).toHaveLength(1);
    // The shorter wait is the less likely accident.
    expect(handovers[0]!.received.from).toBe('chitra');
  });

  it('splits a group that is too large to review', () => {
    // Two rings of six, tied together by one weaker trail between them.
    const ring = (names: string, day: number) =>
      [...names].map((name, i) =>
        pay(day + i * 0.1, name, names[(i + 1) % names.length]!, 500_000 * 0.97 ** i),
      );
    const tie = [pay(61, 'a', 'u', 9_000), pay(63.5, 'u', 'v', 8_000)];
    const payments = [...ring('abcdef', 60), ...ring('uvwxyz', 61), ...tie];
    const loose = { ...RING_FINDER_SETTINGS, trailChance: 0.05, mostMembers: 12 };
    expect(findRings(payments, END, loose)).toHaveLength(1);
    const groups = findRings(payments, END, { ...loose, mostMembers: 10 });
    expect(groups.map(({ memberIds }) => memberIds.toSorted().join('')).toSorted()).toEqual([
      'abcdef',
      'uvwxyz',
    ]);
  });
});
