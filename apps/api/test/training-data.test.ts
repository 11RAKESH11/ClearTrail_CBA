import { describe, expect, it } from 'vitest';
import {
  generateTrainingData,
  PATTERNS,
  TRAINING_DAYS,
  TRAINING_START,
} from '../src/ml/training-data';

const config = { seed: 'training-test', customers: 150, instances: 4 };
const data = generateTrainingData(config);
const { customers, transactions, labels } = data;
const byId = new Map(transactions.map((transaction) => [transaction.id, transaction]));
const events = [...labels.scenarios, ...labels.lookAlikes];
const median = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;

describe('training data', () => {
  it('gives the same data for the same seed and different data for another', () => {
    expect(generateTrainingData(config)).toEqual(data);
    expect(generateTrainingData({ ...config, seed: 'other' }).transactions[0]?.id).not.toBe(
      transactions[0]?.id,
    );
  });

  it('never lets a customer spend money the account does not hold', () => {
    const balances = new Map<string, number>();
    let previous = -Infinity;
    for (const { at, source, target, amountPaise } of transactions) {
      expect(at).toBeGreaterThanOrEqual(previous);
      expect(Number.isSafeInteger(amountPaise) && amountPaise > 0).toBe(true);
      previous = at;
      balances.set(target, (balances.get(target) ?? 0) + amountPaise);
      if (source.startsWith('INTERNAL_')) continue;
      balances.set(source, (balances.get(source) ?? 0) - amountPaise);
      expect(balances.get(source)).toBeGreaterThanOrEqual(0);
    }
    expect(previous).toBeLessThan(TRAINING_START + TRAINING_DAYS * 86_400_000);
  });

  it('labels every pattern and an equal number of innocent look-alikes', () => {
    for (const { typology, lookAlike } of PATTERNS) {
      expect(labels.scenarios.filter((event) => event.typology === typology)).toHaveLength(4);
      expect(labels.lookAlikes.filter((event) => event.typology === lookAlike)).toHaveLength(4);
    }
    const owners = new Map(
      customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id] as const)),
    );
    for (const event of events) {
      expect(event.transactionIds.length).toBeGreaterThan(0);
      for (const id of event.transactionIds) {
        const { source, target } = byId.get(id)!;
        const parties = [owners.get(source), owners.get(target)];
        expect(parties.some((party) => party && event.participantIds.includes(party))).toBe(true);
      }
    }
    expect(new Set(events.map((event) => event.customerId)).size).toBe(events.length);
  });

  it('closes each circular flow with the labelled customer', () => {
    for (const event of labels.scenarios.filter(({ typology }) => typology === 'Circular flow')) {
      const path = event.transactionIds.map((id) => byId.get(id)!);
      const owner = customers.find(({ id }) => id === event.customerId)!;
      expect(path[0]!.source).toBe(path.at(-1)!.target);
      expect(owner.accounts).toContain(path.at(-1)!.source);
    }
  });

  it('gives suspicious customers the same everyday activity as everyone else', () => {
    const labelled = new Set(events.flatMap((event) => event.transactionIds));
    const everyday = new Map<string, number>();
    for (const { id, source, target } of transactions) {
      if (labelled.has(id)) continue;
      for (const account of [source, target]) {
        everyday.set(account, (everyday.get(account) ?? 0) + 1);
      }
    }
    const activity = (wanted: (id: string) => boolean) =>
      median(
        customers
          .filter((customer) => !customer.dormant && wanted(customer.id))
          .map((customer) => everyday.get(customer.accounts[0]!) ?? 0),
      );
    const suspicious = new Set(labels.scenarios.map((event) => event.customerId));
    const ratio = activity((id) => suspicious.has(id)) / activity((id) => !suspicious.has(id));
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.4);
  });

  it('varies the suspicious amounts instead of repeating fixed ones', () => {
    const amounts = labels.scenarios
      .filter(({ typology }) => typology === 'High value')
      .map((event) => byId.get(event.transactionIds[0]!)!.amountPaise);
    expect(new Set(amounts).size).toBe(amounts.length);
  });

  it('refuses a dataset too small for its patterns', () => {
    expect(() => generateTrainingData({ seed: 'x', customers: 20, instances: 1 })).toThrow(
      'at least 30 customers',
    );
    expect(() => generateTrainingData({ seed: 'x', instances: 0 })).toThrow('at least one');
  });
});
