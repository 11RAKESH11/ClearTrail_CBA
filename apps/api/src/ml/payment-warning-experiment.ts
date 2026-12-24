import {
  findUnusualPayment,
  PAYMENT_WARNING_SETTINGS,
  type MonitoringTransaction,
  type PaymentWarningSettings,
  type SentPayment,
} from '@cleartrail/core';
import { buildDailyFeatures, type FeatureCustomer } from './daily-features';
import { featureColumns } from './feature-columns';
import { UnusualActivityModel, type Facts } from './model';
import {
  FIRST_EVENT_DAY,
  generateScamData,
  SCAM_DATA_VERSION,
  type LabelledPayments,
  type ScamDataConfig,
} from './scam-data';
import { CASH, EXTERNAL, TRAINING_DAYS, TRAINING_START } from './training-data';
import { trainingHistories } from './training-features';

/**
 * Compares the warning before unusual payments with simpler rules and with the AI model, on
 * simulated banks. The results are in docs/payment-warnings.md. Never opens a database.
 */
const DAY = 86_400_000;
const FROM = TRAINING_START + FIRST_EVENT_DAY * DAY;
const YEARS = (TRAINING_DAYS - FIRST_EVENT_DAY) / 365;
/** Customers who declared less than this for a month have a small income. */
const SMALL_INCOME_PAISE = 30_000_00;

export interface Payer {
  monthlyIncomePaise: number;
  /** Everything they sent to other people, oldest first. */
  payments: (SentPayment & { id: string })[];
  /** Everything that happened on their accounts, which is what the model reads. */
  history: MonitoringTransaction[];
  profile: FeatureCustomer;
}
export interface WarningBank {
  payers: Map<string, Payer>;
  /** Customers who only live their ordinary life. */
  ordinary: string[];
  events: LabelledPayments[];
}

export function makeWarningBank(config: ScamDataConfig): WarningBank {
  const { customers, transactions, events, ordinary } = generateScamData(config);
  const owners = Object.fromEntries(
    customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id])),
  );
  const profiles = Object.fromEntries(customers.map((customer) => [customer.id, customer]));
  const histories = trainingHistories({
    generatorVersion: SCAM_DATA_VERSION,
    owners,
    profiles,
    transactions,
  });
  const payers = new Map<string, Payer>(
    customers.map(({ id, declaredMonthlyTurnoverPaise, accountOpenedAt }) => [
      id,
      {
        monthlyIncomePaise: declaredMonthlyTurnoverPaise,
        payments: [],
        history: histories.get(id) ?? [],
        profile: { declaredMonthlyTurnoverPaise, accountOpenedAtMs: accountOpenedAt },
      },
    ]),
  );
  for (const { id, at, amountPaise, source, target, externalAccount } of transactions) {
    const payer = owners[source];
    if (!payer || target === CASH || owners[target] === payer) continue;
    const payee = target === EXTERNAL ? `external:${externalAccount}` : target;
    payers.get(payer)!.payments.push({ id, atMs: at, amountPaise, payee });
  }
  return { payers, ordinary, events: events.filter((event) => event.transactionIds.length > 0) };
}

/** Decides whether to warn before a payment, from what the customer did until then. */
export type WarningRule = (
  payment: Payer['payments'][number],
  payer: Payer,
  earlier: SentPayment[],
) => boolean;

export const warningWith =
  (change: Partial<PaymentWarningSettings> = {}): WarningRule =>
  (payment, { monthlyIncomePaise }, earlier) => {
    const settings = { ...PAYMENT_WARNING_SETTINGS, ...change };
    return findUnusualPayment(payment, { monthlyIncomePaise, earlier }, settings) !== null;
  };

/** The same warning, only if the payment is also larger than any the customer lately made. */
export const onlyLargest: WarningRule = (payment, { monthlyIncomePaise }, earlier) => {
  const found = findUnusualPayment(payment, { monthlyIncomePaise, earlier });
  return found !== null && payment.amountPaise + found.recentPaise > (found.largestPaise ?? 0);
};

let model: UnusualActivityModel | undefined;
const percentiles = new WeakMap<object, number>();
/** Warns when the AI model finds the day unusual, with this payment as the last one of the day. */
export const modelRule =
  (leastPercentile: number): WarningRule =>
  (payment, payer, earlier) => {
    if (payment.amountPaise < PAYMENT_WARNING_SETTINGS.lowestLimitPaise) return false;
    const newSince = payment.atMs - PAYMENT_WARNING_SETTINGS.recentDays * DAY;
    if (earlier.some(({ payee, atMs }) => payee === payment.payee && atMs <= newSince)) {
      return false;
    }
    let percentile = percentiles.get(payment);
    if (percentile === undefined) {
      const last = payer.history.findIndex(({ id }) => id === payment.id);
      const day = buildDailyFeatures(payer.history.slice(0, last + 1), payer.profile).at(-1)!;
      model ??= UnusualActivityModel.load();
      percentile = model.score(featureColumns(day) as unknown as Facts).percentile;
      percentiles.set(payment, percentile);
    }
    return percentile >= leastPercentile;
  };

/** The rules compared in the final test. The model's limit gives about as many warnings as ours. */
export const RULES = {
  chosen: warningWith(),
  sameLimitForAll: warningWith({ lowestLimitPaise: PAYMENT_WARNING_SETTINGS.highestLimitPaise }),
  everyNewPayee: ({ payee }, _, earlier) => !earlier.some((sent) => sent.payee === payee),
  everyLargePayment: ({ amountPaise }) => amountPaise >= PAYMENT_WARNING_SETTINGS.highestLimitPaise,
  model: modelRule(67),
} satisfies Record<string, WarningRule>;

export interface WarningResult {
  customers: number;
  /** Warnings that customers living their ordinary life got while they were watched. */
  warnings: number;
  /** The same, in their first 30 days at the bank. */
  firstMonthWarnings: number;
  events: {
    kind: LabelledPayments['kind'];
    scam: boolean;
    smallIncome: boolean;
    warned: boolean;
    paise: number;
    /** What was still to be sent when the first warning appeared. */
    afterWarningPaise: number;
  }[];
}

export function measure(bank: WarningBank, warns: WarningRule): WarningResult {
  const warnsAt = (payer: Payer, i: number) =>
    warns(payer.payments[i]!, payer, payer.payments.slice(0, i));
  const result: WarningResult = {
    customers: bank.ordinary.length,
    warnings: 0,
    firstMonthWarnings: 0,
    events: [],
  };
  for (const id of bank.ordinary) {
    const payer = bank.payers.get(id)!;
    for (const [i, { atMs }] of payer.payments.entries()) {
      const early = atMs < TRAINING_START + 30 * DAY;
      if ((!early && atMs < FROM) || !warnsAt(payer, i)) continue;
      if (early) result.firstMonthWarnings += 1;
      else result.warnings += 1;
    }
  }
  for (const { kind, scam, customerId, transactionIds } of bank.events) {
    const payer = bank.payers.get(customerId)!;
    const event = {
      kind,
      scam,
      smallIncome: payer.monthlyIncomePaise < SMALL_INCOME_PAISE,
      warned: false,
      paise: 0,
      afterWarningPaise: 0,
    };
    for (const [i, { id, amountPaise }] of payer.payments.entries()) {
      if (!transactionIds.includes(id)) continue;
      event.warned ||= warnsAt(payer, i);
      event.paise += amountPaise;
      if (event.warned) event.afterWarningPaise += amountPaise;
    }
    result.events.push(event);
  }
  return result;
}

const total = <T>(items: T[], of: (item: T) => number) =>
  items.reduce((sum, item) => sum + of(item), 0);

export function summarise(banks: WarningResult[]) {
  const customers = total(banks, (bank) => bank.customers);
  const events = banks.flatMap((bank) => bank.events);
  const scams = events.filter(({ scam }) => scam);
  const warned = (group: WarningResult['events']) =>
    total(group, (event) => Number(event.warned)) / group.length;
  const averageLossAfterWarning = (group: WarningResult['events']) =>
    total(group, ({ afterWarningPaise, paise }) => afterWarningPaise / paise) / group.length;
  return {
    warningsPerYear: total(banks, (bank) => bank.warnings) / customers / YEARS,
    firstMonthWarnings: total(banks, (bank) => bank.firstMonthWarnings) / customers,
    scams: scams.length,
    scamsWarned: warned(scams),
    /** Of all the money sent to scammers. A few large losses decide this number. */
    moneyAfterWarning:
      total(scams, (event) => event.afterWarningPaise) / total(scams, (event) => event.paise),
    /** Of one victim's loss, on average. */
    lossAfterWarning: averageLossAfterWarning(scams),
    smallIncomeLossAfterWarning: averageLossAfterWarning(
      scams.filter(({ smallIncome }) => smallIncome),
    ),
    genuineWarned: warned(events.filter(({ scam }) => !scam)),
    warnedByKind: Object.fromEntries(
      [...new Set(events.map(({ kind }) => kind))].map((name) => [
        name,
        warned(events.filter(({ kind }) => kind === name)),
      ]),
    ),
  };
}
