import {
  MAX_TRANSACTION_PAISE,
  type OccupationCode,
  type TransactionType,
  type TransferPurpose,
} from '@cleartrail/core';
import { createHash } from 'node:crypto';
import { createRandom, type Random } from './random';

/**
 * Synthetic data for training and testing the risk model.
 *
 * Every customer first gets an ordinary life: income, bills, shopping and cash. Only then are some
 * customers picked at random to carry out a suspicious pattern, and as many others to do something
 * innocent that looks similar. A model therefore cannot find the suspicious customers by looking
 * for empty accounts, fixed amounts or fixed dates.
 *
 * This is separate from ../simulation, whose fixed amounts test the rules at their exact limits.
 */
export const TRAINING_DATA_VERSION = 'ml-1.0';
export const TRAINING_DAYS = 180;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Midnight in India on 1 January 2026. */
export const TRAINING_START = Date.UTC(2026, 0, 1) - 5.5 * HOUR;
export const CASH = 'INTERNAL_CASH';
export const EXTERNAL = 'INTERNAL_EXTERNAL';

export const PATTERNS = [
  { typology: 'High value', lookAlike: 'Property purchase' },
  { typology: 'Burst', lookAlike: 'Bill day' },
  { typology: 'Structuring', lookAlike: 'Festival takings' },
  { typology: 'Pass-through', lookAlike: 'Bonus invested' },
  { typology: 'Dormant reactivation', lookAlike: 'Seasonal account' },
  { typology: 'Spending spike', lookAlike: 'Medical emergency' },
  { typology: 'Profile mismatch', lookAlike: 'Vehicle sale' },
  { typology: 'Fan-in', lookAlike: 'Group booking' },
  { typology: 'Fan-out', lookAlike: 'Festival gifts' },
  { typology: 'Circular flow', lookAlike: 'Shared expenses' },
] as const;
export type Typology = (typeof PATTERNS)[number]['typology'];
export type LookAlike = (typeof PATTERNS)[number]['lookAlike'];

/** Occupation, share of customers, usual monthly income in rupees and purchases per day. */
const PERSONAS = [
  { occupation: 'SALARIED', share: 0.42, income: 55_000, purchases: 0.75 },
  { occupation: 'BUSINESS_OWNER', share: 0.13, income: 160_000, purchases: 0.6 },
  { occupation: 'SELF_EMPLOYED', share: 0.15, income: 70_000, purchases: 0.6 },
  { occupation: 'STUDENT', share: 0.14, income: 14_000, purchases: 0.8 },
  { occupation: 'RETIRED', share: 0.1, income: 32_000, purchases: 0.4 },
  { occupation: 'HOMEMAKER', share: 0.06, income: 20_000, purchases: 0.5 },
] as const satisfies readonly {
  occupation: OccupationCode;
  share: number;
  income: number;
  purchases: number;
}[];

export interface TrainingCustomer {
  id: string;
  userId: string;
  serial: number;
  accounts: string[];
  occupation: OccupationCode;
  monthlyIncome: number;
  declaredMonthlyTurnoverPaise: number;
  accountOpenedAt: number;
  purchases: number;
  /** Has not used the account since opening it, until an event brings it back into use. */
  dormant: boolean;
}

export interface TrainingTransaction {
  id: string;
  order: number;
  at: number;
  amountPaise: number;
  source: string;
  target: string;
  type: TransactionType;
  payroll?: true;
  purpose?: TransferPurpose;
  externalAccount?: string;
}

interface LabelledEvent {
  customerId: string;
  participantIds: string[];
  transactionIds: string[];
}

export interface TrainingLabels {
  version: string;
  seed: string;
  transactionCount: number;
  normalCustomers: string[];
  scenarios: (LabelledEvent & { typology: Typology; variant: 'Subtle' | 'Obvious' })[];
  lookAlikes: (LabelledEvent & { typology: LookAlike })[];
}

export interface TrainingDataConfig {
  seed: string;
  customers?: number;
  /** How many times each suspicious pattern, and each innocent look-alike, happens. */
  instances?: number;
}

/** An amount in rupees, or a function of the balance held when the payment is made. */
type Amount = number | ((balance: number) => number);

export interface PlannedPosting {
  at: number;
  source: string;
  target: string;
  amount: Amount;
  type: TransactionType;
  payroll?: true;
  purpose?: TransferPurpose;
  externalAccount?: string;
  /** Collects the identifiers of the transactions that belong to a labelled event. */
  event?: { transactionIds: string[] };
}

export function generateTrainingData(config: TrainingDataConfig) {
  const { id, customers, planned, scenarios, lookAlikes } = planTrainingBank(config);
  const transactions = post(planned, id);
  const involved = new Set(scenarios.flatMap(({ participantIds }) => participantIds));
  const labels: TrainingLabels = {
    version: TRAINING_DATA_VERSION,
    seed: config.seed,
    transactionCount: transactions.length,
    normalCustomers: customers.map((customer) => customer.id).filter((key) => !involved.has(key)),
    scenarios,
    lookAlikes,
  };
  return { customers, transactions, labels };
}

/** Plans the customers, their ordinary lives and the labelled events, without posting anything. */
export function planTrainingBank({
  seed,
  customers: customerCount = 600,
  instances = 12,
}: TrainingDataConfig) {
  const eventCount = instances * PATTERNS.length;
  if (!Number.isInteger(instances) || instances < 1) {
    throw new RangeError('Use at least one instance of each pattern.');
  }
  // Two events per pattern, plus ordinary customers to act as payees, senders and ring members.
  if (!Number.isInteger(customerCount) || customerCount < eventCount * 3) {
    throw new RangeError(`Use at least ${eventCount * 3} customers for ${instances} instances.`);
  }

  const id = (name: string) => {
    const h = createHash('sha256')
      .update(JSON.stringify([TRAINING_DATA_VERSION, seed, name]))
      .digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
  const planned: PlannedPosting[] = [];

  const customers = createCustomers(customerCount, id, createRandom(seed, 'customers'));
  const roles = createRandom(seed, 'roles').shuffle(customers);
  const suspicious = roles.slice(0, eventCount);
  const innocent = roles.slice(eventCount, eventCount * 2);
  const others = roles.slice(eventCount * 2);

  // Dormant accounts are needed for two of the events. A few more simply stay quiet.
  const patternAt = (index: number) => PATTERNS[index % PATTERNS.length]!;
  for (const group of [suspicious, innocent]) {
    for (const [index, customer] of group.entries()) {
      customer.dormant = patternAt(index).typology === 'Dormant reactivation';
    }
  }
  for (const customer of others.slice(0, Math.ceil(others.length * 0.08))) customer.dormant = true;
  const active = others.filter((customer) => !customer.dormant);
  const inUse = customers.filter((customer) => !customer.dormant);
  const merchants = inUse.filter((customer) => customer.occupation === 'BUSINESS_OWNER');

  for (const customer of customers) {
    planOrdinaryLife(
      customer,
      merchants,
      inUse,
      createRandom(seed, `life-${customer.serial}`),
      planned,
    );
  }

  const scenarios: TrainingLabels['scenarios'] = [];
  const lookAlikes: TrainingLabels['lookAlikes'] = [];
  for (const [index, customer] of suspicious.entries()) {
    const random = createRandom(seed, `scenario-${index}`);
    const { typology } = patternAt(index);
    const subtle = random.chance(0.45);
    const event = { customerId: customer.id, participantIds: [customer.id], transactionIds: [] };
    planSuspicious(typology, { customer, others: active, random, subtle, event, planned });
    scenarios.push(
      Object.assign(event, { typology, variant: subtle ? 'Subtle' : 'Obvious' } as const),
    );
  }
  for (const [index, customer] of innocent.entries()) {
    const random = createRandom(seed, `look-alike-${index}`);
    const { lookAlike } = patternAt(index);
    const event = { customerId: customer.id, participantIds: [customer.id], transactionIds: [] };
    planInnocent(lookAlike, { customer, others: active, random, subtle: false, event, planned });
    lookAlikes.push(Object.assign(event, { typology: lookAlike }));
  }

  return { id, customers, active, planned, scenarios, lookAlikes };
}

function createCustomers(count: number, id: (name: string) => string, random: Random) {
  return Array.from({ length: count }, (_, serial): TrainingCustomer => {
    let draw = random.between(0, 1);
    const persona =
      PERSONAS.find(({ share }) => {
        draw -= share;
        return draw < 0;
      }) ?? PERSONAS[0];
    const monthlyIncome = Math.round(random.around(persona.income, 0.4) / 500) * 500;
    return {
      id: id(`customer-${serial}`),
      userId: id(`user-${serial}`),
      serial,
      accounts: [
        id(`account-${serial}-1`),
        ...(random.chance(0.3) ? [id(`account-${serial}-2`)] : []),
      ],
      occupation: persona.occupation,
      monthlyIncome,
      // People round this figure and do not always keep it up to date.
      declaredMonthlyTurnoverPaise:
        Math.round((monthlyIncome * random.between(0.8, 1.6)) / 1_000) * 1_000 * 100,
      accountOpenedAt: TRAINING_START - Math.floor(random.between(60, 900) * DAY),
      purchases: persona.purchases * random.between(0.6, 1.4),
      dormant: false,
    };
  });
}

/** Mostly daytime, with a few late-night payments, as ordinary customers also have. */
function ordinaryTime(day: number, random: Random) {
  const hour = random.chance(0.05) ? random.between(22, 29) : random.between(8, 22);
  return TRAINING_START + day * DAY + Math.floor(hour * HOUR);
}

export function externalAccount(random: Random, pool = 9_000_000) {
  return String(700_000_000_000 + random.int(1, pool));
}

function planOrdinaryLife(
  customer: TrainingCustomer,
  merchants: TrainingCustomer[],
  friends: TrainingCustomer[],
  random: Random,
  planned: PlannedPosting[],
) {
  const { monthlyIncome: income, occupation } = customer;
  const [account, savings] = customer.accounts as [string, string?];
  const add = (posting: PlannedPosting) => planned.push(posting);
  add({
    // Paid in when the account was opened, so it is not mistaken for a sudden credit later.
    at: customer.accountOpenedAt + random.int(5, 600) * MINUTE,
    source: CASH,
    target: account,
    amount: random.around(income * 3, 0.8),
    type: 'TRANSFER',
    payroll: true,
  });
  if (customer.dormant) return;

  const landlord = externalAccount(random);
  const billers = Array.from({ length: random.int(2, 4) }, () => externalAccount(random, 400));
  const shops = Array.from({ length: 6 }, () => externalAccount(random, 5_000));
  const localShops = Array.from({ length: 3 }, () => random.pick(merchants));
  const circle = Array.from({ length: random.int(2, 5) }, () => random.pick(friends));
  const payDay = random.int(0, 6);
  const paid = occupation !== 'BUSINESS_OWNER' && occupation !== 'SELF_EMPLOYED';

  for (let month = 0; month * 30 < TRAINING_DAYS; month += 1) {
    const first = month * 30;
    if (paid) {
      add({
        at: TRAINING_START + (first + payDay) * DAY + random.int(6 * 60, 12 * 60) * MINUTE,
        source: CASH,
        target: account,
        amount: income * random.between(0.95, 1.05),
        type: 'TRANSFER',
        payroll: true,
      });
    } else if (occupation === 'SELF_EMPLOYED') {
      // Clients pay irregularly.
      for (let i = random.int(1, 4), parts = i; i > 0; i -= 1) {
        add({
          at: ordinaryTime(first + random.int(0, 29), random),
          source: CASH,
          target: account,
          amount: random.around(income / parts, 0.4),
          type: 'DEPOSIT',
        });
      }
    }
    if (random.chance(0.5)) {
      add({
        at: ordinaryTime(first + random.int(3, 9), random),
        source: account,
        target: EXTERNAL,
        externalAccount: landlord,
        amount: income * random.between(0.18, 0.3),
        type: 'PAYMENT',
        purpose: 'BILLS',
      });
    }
    for (const biller of billers) {
      add({
        at: ordinaryTime(first + random.int(0, 29), random),
        source: account,
        target: EXTERNAL,
        externalAccount: biller,
        amount: random.around(income * 0.02, 0.5),
        type: 'PAYMENT',
        purpose: 'BILLS',
      });
    }
    if (savings) {
      add({
        at: ordinaryTime(first + random.int(5, 20), random),
        source: account,
        target: savings,
        amount: income * random.between(0.05, 0.2),
        type: 'TRANSFER',
        purpose: 'SAVINGS',
      });
    }
    // An occasional bigger purchase, trip or repair.
    if (random.chance(0.25)) {
      add({
        at: ordinaryTime(first + random.int(0, 29), random),
        source: account,
        target: EXTERNAL,
        externalAccount: externalAccount(random),
        amount: random.around(income * 0.5, 0.6),
        type: 'PAYMENT',
        purpose: 'OTHER',
      });
    }
  }

  for (let day = 0; day < TRAINING_DAYS; day += 1) {
    if (occupation === 'BUSINESS_OWNER' && random.chance(0.4)) {
      add({
        at: ordinaryTime(day, random),
        source: CASH,
        target: account,
        amount: random.around(income / 12, 0.5),
        type: 'DEPOSIT',
      });
    }
    if (occupation === 'BUSINESS_OWNER' && random.chance(0.1)) {
      add({
        at: ordinaryTime(day, random),
        source: account,
        target: EXTERNAL,
        externalAccount: random.pick(shops),
        amount: random.around(income * 0.18, 0.4),
        type: 'PAYMENT',
        purpose: 'OTHER',
      });
    }
    for (let i = random.chance(customer.purchases) ? random.int(1, 2) : 0; i > 0; i -= 1) {
      const local = random.pick(localShops);
      const inBank = local !== customer && random.chance(0.3);
      add({
        at: ordinaryTime(day, random),
        source: account,
        amount: random.around(Math.max(120, income * 0.008), 0.7),
        purpose: 'OTHER',
        ...(inBank
          ? { target: local.accounts[0]!, type: 'TRANSFER' }
          : { target: EXTERNAL, type: 'PAYMENT', externalAccount: random.pick(shops) }),
      });
    }
    if (random.chance(0.04)) {
      const friend = random.pick(circle);
      if (friend !== customer) {
        add({
          at: ordinaryTime(day, random),
          source: account,
          target: friend.accounts[0]!,
          amount: random.around(income * 0.04, 0.7),
          type: 'TRANSFER',
          purpose: 'FAMILY',
        });
      }
    }
    if (random.chance(0.05)) {
      add({
        at: ordinaryTime(day, random),
        source: account,
        target: CASH,
        amount: random.int(1, 10) * 500,
        type: 'WITHDRAWAL',
      });
    }
  }
}

interface EventContext {
  customer: TrainingCustomer;
  others: TrainingCustomer[];
  random: Random;
  subtle: boolean;
  event: LabelledEvent;
  planned: PlannedPosting[];
}

/** Helpers shared by suspicious patterns and their innocent look-alikes. */
function eventTools({ customer, others, random, event, planned }: EventContext) {
  const account = customer.accounts[0]!;
  const add = (posting: Omit<PlannedPosting, 'event'>) => planned.push({ ...posting, event });
  /** Splits a share of the balance held at the first payment into uneven parts. */
  function shareOfBalance(share: number, parts: number) {
    const weights = Array.from({ length: parts }, () => random.between(0.6, 1.4));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let opening: number | null = null;
    return weights.map((weight) => (balance: number) => {
      opening ??= balance;
      return (opening * share * weight) / total;
    });
  }
  return {
    account,
    add,
    shareOfBalance,
    /** Leaves room for events lasting up to 26 days. */
    startDay: (longest = 3) => random.int(20, TRAINING_DAYS - 1 - longest),
    people: (count: number) =>
      random.shuffle(others.filter((other) => other !== customer)).slice(0, count),
    payOut: (at: number, amount: Amount, purpose: TransferPurpose = 'OTHER') =>
      add({
        at,
        source: account,
        target: EXTERNAL,
        externalAccount: externalAccount(random),
        amount,
        type: 'PAYMENT',
        purpose,
      }),
    cashIn: (at: number, amount: Amount) =>
      add({ at, source: CASH, target: account, amount, type: 'DEPOSIT' }),
    creditIn: (at: number, amount: Amount) =>
      add({ at, source: CASH, target: account, amount, type: 'TRANSFER', payroll: true }),
  };
}

function planSuspicious(typology: Typology, context: EventContext) {
  const { customer, random, subtle, event } = context;
  const { account, add, shareOfBalance, startDay, people, payOut, cashIn } = eventTools(context);
  const income = customer.monthlyIncome;
  const time = (day: number) =>
    random.chance(0.3)
      ? TRAINING_START + day * DAY + random.int(22 * 60, 29 * 60) * MINUTE
      : ordinaryTime(day, random);
  switch (typology) {
    case 'High value': {
      const day = startDay();
      cashIn(
        time(day),
        subtle ? random.between(500_000, 990_000) : random.between(1_010_000, 3_000_000),
      );
      return;
    }
    case 'Burst': {
      const payments = subtle ? random.int(4, 5) : random.int(6, 12);
      let at = time(startDay());
      for (const amount of shareOfBalance(random.between(0.3, 0.8), payments)) {
        payOut(at, amount);
        at += random.int(25, subtle ? 240 : 80) * 1_000;
      }
      return;
    }
    case 'Structuring': {
      const deposits = subtle ? random.int(3, 5) : random.int(3, 6);
      let day = startDay(12);
      for (let i = 0; i < deposits; i += 1) {
        cashIn(
          ordinaryTime(day, random),
          subtle ? random.between(450_000, 890_000) : random.between(900_000, 999_000),
        );
        day += random.int(1, 2);
      }
      return;
    }
    case 'Pass-through': {
      const at = time(startDay());
      const received = subtle ? random.between(60_000, 195_000) : random.between(200_000, 900_000);
      cashIn(at, received);
      const payments = random.int(1, 4);
      const sent = received * random.between(subtle ? 0.6 : 0.82, 0.98);
      for (let i = 1; i <= payments; i += 1) {
        payOut(
          at + Math.floor((i * random.between(0.5, subtle ? 30 : 18) * HOUR) / payments),
          sent / payments,
        );
      }
      return;
    }
    case 'Dormant reactivation': {
      const day = startDay(6);
      const received = subtle ? random.between(30_000, 95_000) : random.between(100_000, 600_000);
      const at = ordinaryTime(day, random);
      cashIn(at, received);
      for (let i = random.int(1, 3), parts = i; i > 0; i -= 1) {
        payOut(at + Math.floor(random.between(4, 90) * HOUR), (received * 0.85) / parts);
      }
      return;
    }
    case 'Spending spike': {
      const at = time(startDay());
      const payments = random.int(2, 6);
      for (const [i, amount] of shareOfBalance(
        random.between(subtle ? 0.35 : 0.65, 0.95),
        payments,
      ).entries()) {
        payOut(at + i * random.int(15, 90) * MINUTE, amount);
      }
      return;
    }
    case 'Profile mismatch': {
      const deposits = random.int(3, 8);
      const first = startDay(25);
      const total = income * (subtle ? random.between(1.5, 3) : random.between(4, 9));
      for (let i = 0; i < deposits; i += 1) {
        cashIn(
          ordinaryTime(first + Math.floor((i * random.between(12, 25)) / deposits), random),
          (total / deposits) * random.between(0.7, 1.3),
        );
      }
      return;
    }
    case 'Fan-in': {
      const at = time(startDay());
      for (const sender of people(subtle ? random.int(5, 9) : random.int(10, 18))) {
        const asked = random.between(2_000, 20_000);
        add({
          at: at + Math.floor(random.between(0, subtle ? 40 : 11) * HOUR),
          source: sender.accounts[0]!,
          target: account,
          amount: (balance) => Math.min(asked, balance * 0.6),
          type: 'TRANSFER',
          purpose: 'OTHER',
        });
      }
      return;
    }
    case 'Fan-out': {
      const receivers = people(subtle ? random.int(5, 9) : random.int(10, 18));
      const amounts = shareOfBalance(random.between(0.4, 0.9), receivers.length);
      const at = time(startDay());
      const gap = ((subtle ? 36 : 10) * HOUR) / receivers.length;
      for (const [i, receiver] of receivers.entries()) {
        add({
          at: at + Math.floor(gap * (i + random.between(0, 0.8))),
          source: account,
          target: receiver.accounts[0]!,
          amount: amounts[i]!,
          type: 'TRANSFER',
          purpose: 'OTHER',
        });
      }
      return;
    }
    case 'Circular flow': {
      const members = people(random.int(2, 4));
      event.participantIds.push(...members.map((member) => member.id));
      // The labelled customer makes the last transfer, the one that closes the circle.
      const [first, ...rest] = members.map((member) => member.accounts[0]!);
      const path = [first!, ...rest, account, first!];
      let at = time(startDay(6));
      // The first amount depends on the balance; each later hop passes most of it on.
      const share = random.between(0.5, 0.9);
      let moving = 0;
      for (let i = 0; i < path.length - 1; i += 1) {
        const kept = random.between(subtle ? 0.72 : 0.88, 0.99);
        add({
          at,
          source: path[i]!,
          target: path[i + 1]!,
          amount: (balance) => (moving = i ? Math.min(moving * kept, balance) : balance * share),
          type: 'TRANSFER',
          purpose: 'OTHER',
        });
        at += Math.floor(random.between(0.3, subtle ? 40 : 8) * HOUR);
      }
    }
  }
}

function planInnocent(lookAlike: LookAlike, context: EventContext) {
  const { customer, random, event } = context;
  const { account, add, shareOfBalance, startDay, people, payOut, cashIn, creditIn } =
    eventTools(context);
  const income = customer.monthlyIncome;
  switch (lookAlike) {
    case 'Property purchase': {
      // A loan or sale credits the account, then the deposit on the property is paid.
      const day = startDay(12);
      const price = random.between(500_000, 3_000_000);
      if (random.chance(0.5)) creditIn(ordinaryTime(day, random), price);
      else cashIn(ordinaryTime(day, random), price);
      payOut(ordinaryTime(day + random.int(1, 12), random), price * random.between(0.9, 0.99));
      return;
    }
    case 'Bill day': {
      let at = ordinaryTime(startDay(), random);
      for (let i = random.int(4, 10); i > 0; i -= 1) {
        payOut(at, random.around(income * 0.03, 0.6), 'BILLS');
        at += random.int(30, 200) * 1_000;
      }
      return;
    }
    case 'Festival takings': {
      let day = startDay(12);
      for (let i = random.int(3, 6); i > 0; i -= 1) {
        cashIn(ordinaryTime(day, random), random.around(420_000, 0.4));
        day += random.int(1, 2);
      }
      return;
    }
    case 'Bonus invested': {
      const at = ordinaryTime(startDay(), random);
      const received = random.around(income * 3, 0.4);
      if (random.chance(0.6)) creditIn(at, received);
      else cashIn(at, received);
      for (let i = random.int(1, 3), parts = i; i > 0; i -= 1) {
        payOut(
          at + Math.floor(random.between(2, 60) * HOUR),
          (received * random.between(0.6, 0.95)) / parts,
          'SAVINGS',
        );
      }
      return;
    }
    case 'Seasonal account': {
      const day = startDay(8);
      cashIn(ordinaryTime(day, random), random.around(110_000, 0.7));
      for (let i = random.int(1, 4); i > 0; i -= 1) {
        payOut(ordinaryTime(day + random.int(1, 8), random), random.around(14_000, 0.8));
      }
      return;
    }
    case 'Medical emergency': {
      const day = startDay();
      const at = TRAINING_START + day * DAY + random.int(0, 29 * 60) * MINUTE;
      const payments = random.int(1, 5);
      for (const [i, amount] of shareOfBalance(random.between(0.3, 0.9), payments).entries()) {
        payOut(at + i * random.int(15, 180) * MINUTE, amount);
      }
      return;
    }
    case 'Vehicle sale': {
      const first = startDay(12);
      const total = income * random.between(1.5, 7);
      const parts = random.int(1, 4);
      for (let i = 0; i < parts; i += 1) {
        cashIn(
          ordinaryTime(first + i * random.int(1, 4), random),
          (total / parts) * random.between(0.8, 1.2),
        );
      }
      return;
    }
    case 'Group booking': {
      const at = ordinaryTime(startDay(4), random);
      const each = random.between(2_000, 12_000);
      const friends = people(random.int(4, 14));
      for (const friend of friends) {
        add({
          at: at + Math.floor(random.between(0, 30) * HOUR),
          source: friend.accounts[0]!,
          target: account,
          amount: (balance) => Math.min(each, balance * 0.6),
          type: 'TRANSFER',
          purpose: 'FAMILY',
        });
      }
      payOut(at + Math.floor(random.between(31, 72) * HOUR), each * friends.length * 1.05);
      return;
    }
    case 'Festival gifts': {
      const at = ordinaryTime(startDay(), random);
      for (const relative of people(random.int(5, 15))) {
        add({
          at: at + Math.floor(random.between(0, 12) * HOUR),
          source: account,
          target: relative.accounts[0]!,
          amount: random.around(income * 0.04, 0.6),
          type: 'TRANSFER',
          purpose: 'FAMILY',
        });
      }
      return;
    }
    case 'Shared expenses': {
      // Flatmates settle what they owe each other, which can also form a circle.
      const [first, second] = people(2);
      event.participantIds.push(first!.id, second!.id);
      const amount = random.around(income * 0.25, 0.6);
      const path = [first!.accounts[0]!, second!.accounts[0]!, account, first!.accounts[0]!];
      let at = ordinaryTime(startDay(8), random);
      for (let i = 0; i < path.length - 1; i += 1) {
        const owed = amount * random.between(0.5, 1.4);
        add({
          at,
          source: path[i]!,
          target: path[i + 1]!,
          amount: (balance) => Math.min(owed, balance * 0.7),
          type: 'TRANSFER',
          purpose: 'FAMILY',
        });
        at += Math.floor(random.between(2, 60) * HOUR);
      }
    }
  }
}

/** Runs the plan in time order. A customer never spends more than the account holds. */
export function post(
  planned: PlannedPosting[],
  id: (name: string) => string,
): TrainingTransaction[] {
  const end = TRAINING_START + TRAINING_DAYS * DAY;
  const balances = new Map<string, number>();
  const transactions: TrainingTransaction[] = [];
  const isInternal = (account: string) => account === CASH || account === EXTERNAL;
  for (const posting of planned.toSorted((a, b) => a.at - b.at)) {
    const { source, target, amount, event, at, ...details } = posting;
    if (at >= end) continue;
    const balance = isInternal(source) ? Infinity : (balances.get(source) ?? 0);
    const wanted = Math.round(typeof amount === 'number' ? amount : amount(balance));
    // An unaffordable everyday purchase does not happen. An event uses what is available.
    if (!event && wanted > balance) continue;
    const rupees = Math.min(wanted, Math.floor(balance), MAX_TRANSACTION_PAISE / 100);
    if (rupees < 1) continue;
    if (!isInternal(source)) balances.set(source, balance - rupees);
    if (!isInternal(target)) balances.set(target, (balances.get(target) ?? 0) + rupees);
    const order = transactions.length;
    const transaction = {
      id: id(`transaction-${order}`),
      order,
      at,
      amountPaise: rupees * 100,
      source,
      target,
      ...details,
    };
    transactions.push(transaction);
    event?.transactionIds.push(transaction.id);
  }
  return transactions;
}
