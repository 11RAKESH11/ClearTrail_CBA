import type { SentPayment } from '@cleartrail/core';
import { describe, expect, it } from 'vitest';
import {
  makeWarningBank,
  measure,
  modelRule,
  onlyLargest,
  RULES,
  summarise,
  warningWith,
  type Payer,
  type WarningBank,
} from '../src/ml/payment-warning-experiment';
import { FIRST_EVENT_DAY, generateScamData, PAYMENT_EVENTS } from '../src/ml/scam-data';
import { TRAINING_START } from '../src/ml/training-data';

const DAY = 86_400_000;
const small = { customers: 200, events: 2 };

describe('the simulated banks with scams', () => {
  const bank = generateScamData({ seed: 'scams-1', ...small });
  const byId = new Map(bank.transactions.map((transaction) => [transaction.id, transaction]));

  it('are the same for the same seed, and different for another one', () => {
    const again = generateScamData({ seed: 'scams-1', ...small });
    expect(again.transactions).toEqual(bank.transactions);
    expect(again.events).toEqual(bank.events);
    const other = generateScamData({ seed: 'scams-2', ...small });
    expect(other.transactions).not.toEqual(bank.transactions);
  });

  it('have every kind of scam and genuine payment, each with its own customer', () => {
    for (const { scam, genuine } of PAYMENT_EVENTS) {
      expect(bank.events.filter(({ kind }) => kind === scam)).toHaveLength(2);
      expect(bank.events.filter(({ kind }) => kind === genuine)).toHaveLength(2);
    }
    const people = bank.events.map(({ customerId }) => customerId);
    expect(new Set(people).size).toBe(people.length);
    expect(bank.ordinary.filter((id) => people.includes(id))).toEqual([]);
    expect(bank.ordinary.length).toBeGreaterThan(100);
  });

  it('take the payments of an event from its customer, after three months', () => {
    const accounts = new Map(bank.customers.map(({ id, accounts: own }) => [id, own]));
    for (const { customerId, transactionIds } of bank.events) {
      for (const id of transactionIds) {
        const { source, at } = byId.get(id)!;
        expect(accounts.get(customerId)).toContain(source);
        expect(at).toBeGreaterThanOrEqual(TRAINING_START + FIRST_EVENT_DAY * DAY);
      }
    }
  });

  it('let patient scammers ask for a little first and wait more than a week', () => {
    const patient = generateScamData({ seed: 'scams-1', ...small, patient: true });
    const payments = new Map(patient.transactions.map((payment) => [payment.id, payment]));
    for (const { scam, transactionIds } of patient.events) {
      const firstToPayee = new Map<string, { at: number; amountPaise: number }>();
      const [first, ...later] = transactionIds.map((id) => payments.get(id)!);
      if (!scam || !first) continue;
      expect(first.amountPaise).toBeLessThanOrEqual(1_000_00);
      for (const payment of [first, ...later]) {
        const payee = payment.externalAccount ?? payment.target;
        const start = firstToPayee.get(payee);
        if (!start) firstToPayee.set(payee, payment);
        else expect(payment.at - start.at).toBeGreaterThan(7 * DAY);
      }
    }
  });

  it('need enough customers', () => {
    expect(() => generateScamData({ seed: 'scams-1', customers: 60, events: 9 })).toThrow(
      RangeError,
    );
  });
});

describe('measuring a rule', () => {
  const at = (day: number) => TRAINING_START + day * DAY;
  const payer = (monthlyIncome: number, ...payments: [string, number, string, number][]) =>
    ({
      monthlyIncomePaise: monthlyIncome * 100,
      payments: payments.map(([id, day, payee, rupees]) => ({
        id,
        atMs: at(day),
        payee,
        amountPaise: rupees * 100,
      })),
      history: [],
      profile: { declaredMonthlyTurnoverPaise: monthlyIncome * 100, accountOpenedAtMs: at(0) },
    }) satisfies Payer;
  const bank: WarningBank = {
    ordinary: ['anu', 'bala'],
    payers: new Map([
      ['anu', payer(50_000, ['a1', 3, 'landlord', 12_000], ['a2', 40, 'shop', 15_000])],
      ['bala', payer(50_000, ['b1', 95, 'shop', 15_000], ['b2', 120, 'shop', 15_000])],
      [
        'chitra',
        payer(
          20_000,
          ['c0', 20, 'landlord', 6_000],
          ['c1', 100, 'scammer', 1_000],
          ['c2', 101, 'scammer', 9_000],
          ['c3', 102, 'scammer', 10_000],
        ),
      ],
      ['dev', payer(90_000, ['d1', 100, 'scammer', 5_000])],
      ['esha', payer(90_000, ['e1', 100, 'hospital', 40_000])],
    ]),
    events: [
      { kind: 'Investment', scam: true, customerId: 'chitra', transactionIds: ['c1', 'c2', 'c3'] },
      { kind: 'Fake seller', scam: true, customerId: 'dev', transactionIds: ['d1'] },
      { kind: 'Hospital bills', scam: false, customerId: 'esha', transactionIds: ['e1'] },
    ],
  };

  it('counts needless warnings, and the money that a warning came before', () => {
    const result = measure(bank, RULES.chosen);
    // Anu's payment on day 40 is neither in the first month nor in the watched three months.
    expect(result).toMatchObject({ customers: 2, warnings: 1, firstMonthWarnings: 1 });
    expect(result.events).toEqual([
      {
        kind: 'Investment',
        scam: true,
        smallIncome: true,
        warned: true,
        paise: 20_000_00,
        afterWarningPaise: 19_000_00,
      },
      {
        kind: 'Fake seller',
        scam: true,
        smallIncome: false,
        warned: false,
        paise: 5_000_00,
        afterWarningPaise: 0,
      },
      {
        kind: 'Hospital bills',
        scam: false,
        smallIncome: false,
        warned: true,
        paise: 40_000_00,
        afterWarningPaise: 40_000_00,
      },
    ]);
  });

  it('adds up several banks', () => {
    const result = measure(bank, RULES.chosen);
    const summary = summarise([result, result]);
    expect(summary).toMatchObject({
      scams: 4,
      scamsWarned: 0.5,
      firstMonthWarnings: 0.5,
      genuineWarned: 1,
      smallIncomeLossAfterWarning: 0.95,
      warnedByKind: { Investment: 1, 'Fake seller': 0, 'Hospital bills': 1 },
    });
    expect(summary.warningsPerYear).toBeCloseTo(0.5 / (90 / 365));
    expect(summary.moneyAfterWarning).toBeCloseTo(19 / 25);
    expect(summary.lossAfterWarning).toBeCloseTo(0.95 / 2);
  });

  it('compares with simpler rules', () => {
    const person = bank.payers.get('bala')!;
    const [first, second] = [person.payments[0]!, person.payments[1]!];
    const ask = (rule: typeof RULES.chosen, payment: SentPayment, earlier: SentPayment[]) =>
      rule({ id: 'x', ...payment }, person, earlier);
    expect(ask(RULES.everyNewPayee, second, [])).toBe(true);
    expect(ask(RULES.everyNewPayee, second, [first])).toBe(false);
    expect(ask(RULES.everyLargePayment, second, [first])).toBe(true);
    const higherLimit = warningWith({ incomeShare: 1, highestLimitPaise: 20_000_00 });
    expect(ask(higherLimit, first, [])).toBe(false);
    expect(ask(onlyLargest, first, [])).toBe(true);
    expect(ask(onlyLargest, first, [{ ...first, payee: 'garage', amountPaise: 1e7 }])).toBe(false);
  });
});

it('gives the model the day up to the payment, and only for new payees', () => {
  const bank = makeWarningBank({ seed: 'scams-1', ...small });
  const event = bank.events.find(({ kind }) => kind === 'Account taken over')!;
  const payer = bank.payers.get(event.customerId)!;
  const last = payer.payments.findIndex(({ id }) => id === event.transactionIds.at(-1));
  const payment = payer.payments[last]!;
  const earlier = payer.payments.slice(0, last);
  // Emptying an account within minutes is about as unusual as a day can be.
  expect(modelRule(95)(payment, payer, earlier)).toBe(true);
  expect(modelRule(101)(payment, payer, earlier)).toBe(false);
  const known = { ...payment, atMs: payment.atMs - 30 * DAY };
  expect(modelRule(0)(payment, payer, [known])).toBe(false);
  expect(modelRule(0)({ ...payment, amountPaise: 100 }, payer, earlier)).toBe(false);
});
