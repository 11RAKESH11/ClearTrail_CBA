import { describe, expect, it } from 'vitest';
import {
  countStrengths,
  gainPerBank,
  GROUPS_PER_REVIEW,
  makeRingBank,
  METHODS,
  REVIEWS,
  reviewBank,
  ringsOf,
  simpleMethod,
  summarise,
  type BankScore,
  type ReviewResult,
  type RingBank,
  type SimpleSettings,
} from '../src/ml/ring-experiment';

const DAY = 86_400_000;
const start = REVIEWS[0]!;
const group = (ring: boolean, names: string, joined = start - DAY): RingBank['groups'][number] => ({
  pattern: ring ? 'Layered chain' : 'Family support',
  ring,
  variant: ring ? 'Fast' : 'One-off',
  joinedAt: new Map([...names].map((name) => [name, joined])),
});
const bank = (groups: RingBank['groups'], alerts: RingBank['alerts'] = []): RingBank => ({
  payments: [],
  alerts,
  groups,
});
const lists =
  (...reviews: string[][]) =>
  (_: unknown, asOf: number) =>
    (reviews[REVIEWS.indexOf(asOf)] ?? []).map((names) => [...names]);

describe('playing the investigator', () => {
  it('counts rings, innocent groups and unrelated groups', () => {
    const result = reviewBank(
      bank([group(true, 'abcd'), group(false, 'efg')]),
      lists(['abc', 'efg', 'xyz']),
    );
    expect(result).toMatchObject({ opened: 3, found: [0], innocent: 1, unrelated: 1 });
  });

  it('opens the highest new groups only, a few at each review', () => {
    const many = ['abc', 'abcd', 'def', 'ghi', 'jkl', 'mno', 'pqr'];
    const result = reviewBank(bank([group(true, 'mno')]), lists(many, many));
    // The first review skips "abcd", which is "abc" again, and runs out of time before "mno".
    expect(result.opened).toBe(GROUPS_PER_REVIEW + 2);
    expect(result.found).toEqual([0]);
  });

  it('counts a ring once, and only while at least three members are active', () => {
    const later = group(true, 'abc', REVIEWS[1]! + 1);
    expect(reviewBank(bank([later]), lists(['abc'], ['abc']))).toMatchObject({
      found: [],
      unrelated: 1,
    });
    // Opened twice because half of the people changed, but it is still one ring.
    const large = group(true, 'abcdef');
    expect(reviewBank(bank([large]), lists(['abc'], ['def']))).toMatchObject({
      opened: 2,
      found: [0],
      unrelated: 0,
    });
  });

  it('counts members of found rings who had no alert before the review', () => {
    const alerts = [
      { customerId: 'a', at: start - DAY, score: 50 },
      { customerId: 'b', at: start + DAY, score: 50 },
    ];
    // "x" is not a member, so it does not count either way.
    expect(reviewBank(bank([group(true, 'abc')], alerts), lists(['abcx']))).toMatchObject({
      members: 3,
      membersWithoutAlert: 2,
    });
  });
});

it('counts how often a group of each strength was a real ring', () => {
  const found = [
    ['abc', 12],
    ['efg', 4.9],
    ['xyz', 5],
  ] as const;
  const find = () =>
    found.map(([names, strength]) => ({ memberIds: [...names], strength, trails: [] }));
  // The same three groups are on the list at every review, but each counts once.
  expect(countStrengths(bank([group(true, 'abcd'), group(false, 'efg')]), find)).toEqual([
    { from: 1, groups: 0, rings: 0 },
    { from: 3, groups: 1, rings: 0 },
    { from: 5, groups: 1, rings: 0 },
    { from: 10, groups: 1, rings: 1 },
  ]);
});

describe('simple methods', () => {
  const settings: SimpleSettings = {
    alertsNeeded: 0,
    lookBackDays: 30,
    leastPaise: 100,
    rankBy: 'money',
    mostMembers: 4,
  };
  const transfer = (from: string, to: string | undefined, amountPaise: number, daysAgo = 1) => ({
    id: `${from}${to}${amountPaise}`,
    at: start - daysAgo * DAY,
    amountPaise,
    type: 'TRANSFER' as const,
    from,
    to,
  });
  const run = (payments: RingBank['payments'], changes = {}, alerts: RingBank['alerts'] = []) =>
    simpleMethod({ ...settings, ...changes })({ payments, alerts }, start).map((names) =>
      names.toSorted().join(''),
    );

  it('links large recent transfers and ranks the groups by money', () => {
    const payments = [
      transfer('a', 'b', 200),
      transfer('b', 'c', 200),
      transfer('d', 'e', 900),
      transfer('f', 'e', 900),
      transfer('a', 'd', 99),
      transfer('a', 'd', 500, 31),
      transfer('a', undefined, 500),
      transfer('x', 'y', 5_000),
    ];
    expect(run(payments)).toEqual(['def', 'abc']);
  });

  it('can ask for an alert on one side or both', () => {
    const payments = [transfer('a', 'b', 200), transfer('b', 'c', 200), transfer('c', 'd', 200)];
    const alerts = ['a', 'b', 'c'].map((customerId) => ({ customerId, at: start - DAY, score: 9 }));
    expect(run(payments, { alertsNeeded: 1 }, alerts)).toEqual(['abcd']);
    expect(run(payments, { alertsNeeded: 2 }, alerts)).toEqual(['abc']);
    const old = alerts.map((alert) => ({ ...alert, at: start - 31 * DAY }));
    expect(run(payments, { alertsNeeded: 1 }, old)).toEqual([]);
  });

  it('drops the smallest links of a group that is too large', () => {
    const payments = [
      transfer('a', 'b', 500),
      transfer('b', 'c', 600),
      transfer('c', 'd', 150),
      transfer('d', 'e', 700),
      transfer('e', 'f', 800),
    ];
    expect(run(payments)).toEqual(['def', 'abc']);
    expect(run(payments, { mostMembers: 6 })).toEqual(['abcdef']);
  });
});

describe('a simulated bank', () => {
  const small = makeRingBank('ring-experiment', { customers: 200, instances: 1, groups: 1 });

  it('gives the methods payments without any answers', () => {
    const facts = new Set(small.payments.flatMap((payment) => Object.keys(payment)));
    expect([...facts].toSorted()).toEqual(
      ['amountPaise', 'at', 'from', 'id', 'payroll', 'to', 'type'].toSorted(),
    );
    const customers = new Set(small.payments.flatMap(({ from, to }) => [from, to]));
    expect(small.alerts.length).toBeGreaterThan(0);
    expect(small.alerts.every(({ customerId }) => customers.has(customerId))).toBe(true);
    // A payment that leaves the bank has no customer on the other side.
    for (const { type, from, to } of small.payments) {
      if (type === 'PAYMENT' || type === 'WITHDRAWAL') expect(from && !to).toBe(true);
    }
  });

  it('has rings that the finder can find', () => {
    const rings = ringsOf(small).map(({ position }) => position);
    const { found } = reviewBank(small, METHODS.finder);
    expect(rings).toEqual(expect.arrayContaining(found));
    expect(found.length / rings.length).toBeGreaterThan(0.6);
  });
});

describe('the pass mark', () => {
  const result = (found: number, innocent = 0): ReviewResult => ({
    opened: 20,
    found: Array.from({ length: found }, (_, i) => i),
    innocent,
    unrelated: 0,
    members: 0,
    membersWithoutAlert: 0,
  });
  const scores = (finder: number[], innocent: number): BankScore[] =>
    finder.map((found, i) => ({
      seed: `bank-${i}`,
      rings: Array.from({ length: 16 }, (_, position) => ({
        position,
        pattern: 'Layered chain',
        version: position % 2 ? 'Fast' : 'Slow',
      })),
      results: {
        finder: result(found, innocent),
        largeTransfers: result(10, 3),
        joinedAlerts: result(8, 1),
      },
    }));

  it('needs a clear gain over both methods and no more innocent groups', () => {
    const clear = summarise(scores([13, 12, 14, 13], 3));
    expect(clear).toMatchObject({ rings: 64, passed: true });
    expect(clear.methods.finder.found).toBe(52);
    expect(clear.methods.largeTransfers.byVersion).toEqual({
      Slow: { rings: 32, found: 20 },
      Fast: { rings: 32, found: 20 },
    });
    expect(summarise(scores([13, 12, 14, 13], 4)).passMark).toEqual({
      beatsLargeTransfers: true,
      beatsJoinedAlerts: true,
      opensNoMoreInnocentGroups: false,
    });
    // Ahead on average, but one bank did much worse, so the gain could be luck.
    const unsure = summarise(scores([15, 5, 14, 11], 0));
    expect(unsure.gains.largeTransfers.average).toBeGreaterThan(0);
    expect(unsure).toMatchObject({ passed: false, passMark: { beatsLargeTransfers: false } });
  });

  it('always draws the same interval', () => {
    const gain = gainPerBank([5, 7, 9, 6], [4, 4, 4, 4]);
    expect(gain).toEqual(gainPerBank([5, 7, 9, 6], [4, 4, 4, 4]));
    expect(gain.gains).toEqual([1, 3, 5, 2]);
    expect(gain.average).toBe(2.75);
    expect(gain.interval[0]).toBeGreaterThanOrEqual(1);
    expect(gain.interval[1]).toBeLessThanOrEqual(5);
  });
});
