import { describe, expect, it } from 'vitest';
import {
  generateRingData,
  GROUP_PATTERNS,
  INNOCENT_VARIANTS,
  RING_VARIANTS,
  type LabelledGroup,
} from '../src/ml/ring-data';
import { generateTrainingData, TRAINING_DAYS, TRAINING_START } from '../src/ml/training-data';

const DAY = 86_400_000;
const config = { seed: 'ring-test', customers: 450, instances: 2, groups: 3 };
const data = generateRingData(config);
const { customers, transactions, labels } = data;
const byId = new Map(transactions.map((transaction) => [transaction.id, transaction]));
const owners = new Map(
  customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id] as const)),
);
const made = labels.groups.filter(({ pattern }) =>
  GROUP_PATTERNS.some(({ ring, innocent }) => pattern === ring || pattern === innocent),
);
const rings = made.filter(({ ring }) => ring);
const payments = (group: LabelledGroup) => group.transactionIds.map((id) => byId.get(id)!);
const between = (group: LabelledGroup) =>
  payments(group).filter(({ source, target }) => owners.has(source) && owners.has(target));

describe('ring data', () => {
  it('gives the same bank for the same seed and a different one for another', () => {
    expect(generateRingData(config)).toEqual(data);
    expect(generateRingData({ ...config, seed: 'other' }).transactions[0]?.id).not.toBe(
      transactions[0]?.id,
    );
  }, 20_000);

  it('keeps every balance at zero or above and every posting inside the period', () => {
    const balances = new Map<string, number>();
    let previous = -Infinity;
    // Calling expect for each of the many payments would take seconds.
    const wrong = transactions.filter(({ at, source, target, amountPaise }) => {
      const valid =
        at >= previous &&
        Number.isSafeInteger(at) &&
        Number.isSafeInteger(amountPaise) &&
        amountPaise > 0;
      previous = at;
      balances.set(target, (balances.get(target) ?? 0) + amountPaise);
      if (!owners.has(source)) return !valid;
      const left = (balances.get(source) ?? 0) - amountPaise;
      balances.set(source, left);
      return !valid || left < 0;
    });
    expect(wrong).toEqual([]);
    // Every account is older than the period, so its opening deposit comes before it.
    const opening = transactions.filter(({ at }) => at < TRAINING_START);
    expect(opening.map(({ target }) => owners.get(target)).toSorted()).toEqual(
      customers.map(({ id }) => id).toSorted(),
    );
    expect(previous).toBeLessThan(TRAINING_START + TRAINING_DAYS * DAY);
  });

  it('makes every kind of ring and an equal number of innocent groups', () => {
    for (const { ring, innocent } of GROUP_PATTERNS) {
      const variants = (pattern: string) =>
        made.filter((group) => group.pattern === pattern).map(({ variant }) => variant);
      expect(variants(ring).toSorted()).toEqual([...RING_VARIANTS].toSorted());
      expect(variants(innocent)).toHaveLength(3);
      expect(new Set(variants(innocent))).toEqual(new Set(INNOCENT_VARIANTS));
    }
    expect(labels.groups.filter(({ pattern }) => pattern === 'Circular flow')).toHaveLength(2);
    expect(labels.groups.filter(({ pattern }) => pattern === 'Shared expenses')).toHaveLength(2);
  });

  it('puts each customer in one group at most, with at least three connected members', () => {
    const members = labels.groups.flatMap(({ memberIds }) => memberIds);
    expect(new Set(members).size).toBe(members.length);
    for (const group of labels.groups) {
      expect(group.memberIds.length).toBeGreaterThanOrEqual(3);
      const reached = new Set(group.memberIds.slice(0, 1));
      for (let size = 0; size !== reached.size;) {
        size = reached.size;
        for (const { source, target } of between(group)) {
          const pair = [owners.get(source)!, owners.get(target)!];
          if (pair.some((member) => reached.has(member))) pair.forEach((id) => reached.add(id));
        }
      }
      expect([...reached].toSorted()).toEqual(group.memberIds.toSorted());
    }
  });

  it('makes slow rings wait days and small rings stay under ₹10,000', () => {
    for (const ring of rings) {
      const transfers = between(ring);
      if (ring.variant === 'Small') {
        expect(Math.max(...transfers.map(({ amountPaise }) => amountPaise))).toBeLessThan(
          1_000_000,
        );
      }
      if (ring.variant === 'Slow') {
        // Whoever receives money from a member keeps it for at least three days.
        for (const { at, source } of transfers) {
          const received = transfers.filter((other) => other.target === source && other.at < at);
          const last = Math.max(...received.map((other) => other.at));
          if (received.length) expect(at - last).toBeGreaterThanOrEqual(3 * DAY);
        }
      }
    }
  });

  it('gives rings and innocent groups overlapping amounts and sizes', () => {
    const range = (groups: LabelledGroup[], measure: (group: LabelledGroup) => number) => {
      const values = groups.map(measure).toSorted((a, b) => a - b);
      return [values[0]!, values[Math.floor(values.length / 2)]!, values.at(-1)!] as const;
    };
    const innocent = made.filter(({ ring }) => !ring);
    const moved = (group: LabelledGroup) =>
      between(group).reduce((sum, { amountPaise }) => sum + amountPaise, 0);
    for (const measure of [moved, ({ memberIds }: LabelledGroup) => memberIds.length]) {
      const [ringLow, ringMiddle, ringHigh] = range(rings, measure);
      const [low, middle, high] = range(innocent, measure);
      expect(ringMiddle).toBeGreaterThan(low);
      expect(ringMiddle).toBeLessThan(high);
      expect(middle).toBeGreaterThan(ringLow);
      expect(middle).toBeLessThan(ringHigh);
    }
  });

  it('never lists ring members as normal customers, and keeps its own version', () => {
    const normal = new Set(labels.normalCustomers);
    expect(
      labels.groups.filter(({ ring }) => ring).flatMap(({ memberIds }) => memberIds),
    ).toSatisfy((members: string[]) => members.every((member) => !normal.has(member)));
    expect(labels.version).not.toBe(
      generateTrainingData({ seed: 'x', customers: 60, instances: 1 }).labels.version,
    );
  });

  it('refuses a bank too small for its groups', () => {
    expect(() => generateRingData({ seed: 'x', customers: 60, instances: 1, groups: 3 })).toThrow(
      'not enough customers',
    );
  });
});
