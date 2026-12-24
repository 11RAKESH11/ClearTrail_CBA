import type { TransferPurpose } from '@cleartrail/core';
import { createRandom, type Random } from './random';
import {
  EXTERNAL,
  externalAccount,
  planTrainingBank,
  post,
  TRAINING_DAYS,
  TRAINING_START,
  type PlannedPosting,
  type TrainingCustomer,
  type TrainingDataConfig,
} from './training-data';

/**
 * Simulated banks where some customers are tricked into paying, for measuring the warning before
 * unusual payments.
 *
 * Every customer first gets the same ordinary life as in the model's training data. Some are then
 * picked at random and fall for a scam, and as many others make a genuine payment that looks much
 * the same. From the payments alone, nobody can tell all of them apart.
 */
export const SCAM_DATA_VERSION = 'scams-1.0';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Events start once three months of ordinary payments show what is usual. */
export const FIRST_EVENT_DAY = 90;

export const PAYMENT_EVENTS = [
  { scam: 'Safe account', genuine: 'New home' },
  { scam: 'Investment', genuine: 'Wedding' },
  { scam: 'Fee for a job or loan', genuine: 'Course fees' },
  { scam: 'Friend on a new number', genuine: 'Helping a friend' },
  { scam: 'Fake seller', genuine: 'Big purchase' },
  { scam: 'Account taken over', genuine: 'Hospital bills' },
] as const;
export type Scam = (typeof PAYMENT_EVENTS)[number]['scam'];
export type GenuineEvent = (typeof PAYMENT_EVENTS)[number]['genuine'];

export interface LabelledPayments {
  kind: Scam | GenuineEvent;
  scam: boolean;
  customerId: string;
  transactionIds: string[];
}

export interface ScamDataConfig extends Omit<TrainingDataConfig, 'instances'> {
  /** How many customers fall for each scam, and how many make each kind of genuine payment. */
  events?: number;
  /** Scammers first ask for a small payment and wait more than a week, to become a known payee. */
  patient?: boolean;
}

type Payee = Pick<PlannedPosting, 'target' | 'type' | 'externalAccount'>;
/** One payment of an event, timed from the moment the event starts. */
interface Step {
  after: number;
  payee: Payee;
  amount: PlannedPosting['amount'];
  purpose?: TransferPurpose;
}

export function generateScamData({ events: count = 5, patient, ...config }: ScamDataConfig) {
  const { seed } = config;
  const { id, customers, active, planned, scenarios, lookAlikes } = planTrainingBank({
    ...config,
    instances: 1,
  });
  const busy = new Set(
    [...scenarios, ...lookAlikes].flatMap(({ participantIds }) => participantIds),
  );
  const free = createRandom(seed, 'scam customers').shuffle(
    active.filter((customer) => !busy.has(customer.id)),
  );
  const events: LabelledPayments[] = [];
  for (const { scam, genuine } of PAYMENT_EVENTS) {
    for (const kind of [scam, genuine]) {
      for (let i = 0; i < count; i += 1) {
        const customer = free.pop();
        if (!customer) throw new RangeError('There are not enough customers for this many events.');
        const random = createRandom(seed, `${kind}-${i}`);
        const steps = planEvent(kind, customer, { others: active, planned, random });
        const longest = Math.max(...steps.map(({ after }) => after)) / DAY;
        const start =
          TRAINING_START +
          random.int(FIRST_EVENT_DAY, Math.floor(TRAINING_DAYS - 1 - longest)) * DAY +
          random.between(8, kind === 'Account taken over' ? 29 : 21) * HOUR;
        const event = { kind, scam: kind === scam, customerId: customer.id, transactionIds: [] };
        if (patient && event.scam) {
          const early = random.between(8, 20) * DAY;
          for (const payee of new Set(steps.map((step) => step.payee))) {
            steps.push({ after: -early, payee, amount: upTo(random.between(100, 1_000)) });
          }
        }
        events.push(event);
        busy.add(customer.id);
        for (const { after, payee, amount, purpose = 'OTHER' } of steps) {
          planned.push({
            at: Math.round(start + after),
            source: customer.accounts[0]!,
            ...payee,
            amount,
            purpose,
            event,
          });
        }
      }
    }
  }
  return {
    customers,
    transactions: post(planned, id),
    events,
    /** Customers who only ever live their ordinary life. */
    ordinary: customers.filter((customer) => !busy.has(customer.id)).map((customer) => customer.id),
  };
}

/** Nobody can send more than they have. */
const upTo = (rupees: number) => (balance: number) => Math.min(rupees, balance * 0.95);

function planEvent(
  kind: Scam | GenuineEvent,
  customer: TrainingCustomer,
  {
    others,
    planned,
    random,
  }: { others: TrainingCustomer[]; planned: PlannedPosting[]; random: Random },
): Step[] {
  const { monthlyIncome: income } = customer;
  const account = customer.accounts[0]!;
  const outside = (): Payee => ({
    target: EXTERNAL,
    type: 'PAYMENT',
    externalAccount: externalAccount(random),
  });
  /** Somebody at the same bank, who may be a mule or an honest person. */
  const someone = (): Payee => ({
    target: random.pick(others.filter((other) => other !== customer)).accounts[0]!,
    type: 'TRANSFER',
  });
  const stranger = () => (random.chance(0.5) ? someone() : outside());
  const payees = (fewest: number, most: number) => {
    const list = Array.from({ length: random.int(fewest, most) }, stranger);
    return () => random.pick(list);
  };
  const share = (low: number, high: number) => {
    const part = random.between(low, high);
    return (balance: number) => balance * part;
  };

  switch (kind) {
    case 'Safe account': {
      // "Your money is in danger. Move it now." Most of it goes within two days.
      const payee = payees(1, 3);
      return Array.from({ length: random.int(1, 4) }, (_, i) => ({
        after: i * random.between(0.5, 14) * HOUR,
        payee: payee(),
        amount: share(0.35, 0.95),
      }));
    }
    case 'Investment': {
      // It starts small and seems to earn well, so every payment is larger than the last.
      const payee = payees(1, 2);
      let after = 0;
      let rupees = income * random.between(0.04, 0.15);
      return Array.from({ length: random.int(3, 6) }, () => {
        const step = { after, payee: payee(), amount: upTo(rupees) };
        after += random.between(2, 6) * DAY;
        rupees *= random.between(1.4, 2.6);
        return step;
      });
    }
    case 'Fee for a job or loan': {
      const payee = payees(1, 2);
      return Array.from({ length: random.int(2, 5) }, (_, i) => ({
        after: i * random.between(0.1, 2.5) * DAY,
        payee: payee(),
        amount: upTo(income * random.between(0.02, 0.18)),
      }));
    }
    case 'Friend on a new number': {
      const payee = stranger();
      return Array.from({ length: random.int(1, 2) }, (_, i) => ({
        after: i * random.between(0.3, 5) * HOUR,
        payee,
        amount: upTo(income * random.between(0.15, 0.8)),
        purpose: 'FAMILY' as const,
      }));
    }
    case 'Fake seller':
      return [{ after: 0, payee: stranger(), amount: upTo(income * random.between(0.05, 0.7)) }];
    case 'Account taken over': {
      // The thief is in a hurry: everything goes within half an hour.
      const payee = payees(1, 3);
      return Array.from({ length: random.int(3, 8) }, (_, i) => ({
        after: i * random.between(0.5, 4) * MINUTE,
        payee: payee(),
        amount: share(0.15, 0.5),
      }));
    }
    case 'New home': {
      const landlord = stranger();
      const rent = income * random.between(0.18, 0.32);
      return [
        { after: 0, payee: landlord, amount: upTo(rent * random.between(2, 3)) },
        {
          after: random.between(1, 8) * DAY,
          payee: outside(),
          amount: upTo(income * random.between(0.05, 0.15)),
        },
      ];
    }
    case 'Wedding': {
      let after = 0;
      return Array.from({ length: random.int(3, 6) }, () => {
        after += random.between(0.5, 6) * DAY;
        return { after, payee: outside(), amount: upTo(income * random.between(0.1, 0.7)) };
      });
    }
    case 'Course fees':
      return [
        {
          after: 0,
          payee: outside(),
          amount: upTo(income * random.between(0.3, 0.9)),
          purpose: 'BILLS',
        },
      ];
    case 'Helping a friend': {
      const known = planned.filter(({ source, purpose }) => {
        return source === account && purpose === 'FAMILY';
      });
      const friend =
        known.length && random.chance(0.5)
          ? { target: random.pick(known).target, type: 'TRANSFER' as const }
          : someone();
      const amount = upTo(income * random.between(0.1, 0.8));
      return [{ after: 0, payee: friend, amount, purpose: 'FAMILY' }];
    }
    case 'Big purchase':
      return [{ after: 0, payee: outside(), amount: upTo(income * random.between(0.3, 1.5)) }];
    case 'Hospital bills': {
      const hospital = outside();
      return Array.from({ length: random.int(1, 3) }, (_, i) => ({
        after: i * random.between(3, 30) * HOUR,
        payee: hospital,
        amount: upTo(income * random.between(0.1, 0.6)),
      }));
    }
  }
}
