import { createRandom, type Random } from './random';
import {
  CASH,
  EXTERNAL,
  externalAccount,
  planTrainingBank,
  post,
  TRAINING_DAYS,
  TRAINING_START,
  type PlannedPosting,
  type TrainingCustomer,
  type TrainingDataConfig,
  type TrainingLabels,
} from './training-data';

/**
 * Simulated banks with groups of customers acting together, for testing the fraud ring finder.
 *
 * Every customer first gets the same ordinary life as in the model's training data. Some of them
 * then form rings, and as many other groups do something innocent that moves money in a similar way.
 * Members are picked at random and keep living normally, so only the group's own payments can give
 * a ring away.
 */
export const RING_DATA_VERSION = 'rings-1.0';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const GROUP_PATTERNS = [
  { ring: 'Collector network', innocent: 'Pooled costs' },
  { ring: 'Layered chain', innocent: 'Family support' },
  { ring: 'Repeating circle', innocent: 'Friends fund' },
  { ring: 'Split and rejoin', innocent: 'Family spending' },
  { ring: 'Cash-out crew', innocent: 'Staff pay' },
  { ring: 'Fake trade', innocent: 'Trading partners' },
] as const;
export type RingPattern = (typeof GROUP_PATTERNS)[number]['ring'];
export type InnocentPattern = (typeof GROUP_PATTERNS)[number]['innocent'];

/** Fast rings pass money on within a day. Slow ones wait days. Small ones keep amounts low. */
export const RING_VARIANTS = ['Fast', 'Slow', 'Small'] as const;
export type RingVariant = (typeof RING_VARIANTS)[number];
/** Innocent groups either repeat every month or happen once. */
export const INNOCENT_VARIANTS = ['Regular', 'One-off'] as const;
export type InnocentVariant = (typeof INNOCENT_VARIANTS)[number];

/** Fewest and most members. */
const SIZES: Record<RingPattern | InnocentPattern, readonly [number, number]> = {
  'Collector network': [4, 8],
  'Layered chain': [4, 7],
  'Repeating circle': [3, 5],
  'Split and rejoin': [5, 8],
  'Cash-out crew': [4, 8],
  'Fake trade': [3, 5],
  'Pooled costs': [3, 6],
  'Family support': [3, 4],
  'Friends fund': [5, 10],
  'Family spending': [5, 8],
  'Staff pay': [4, 9],
  'Trading partners': [3, 5],
};
/** How many members, starting with the first, must run a business. */
const BUSINESSES: Partial<Record<RingPattern | InnocentPattern, number>> = {
  'Fake trade': Infinity,
  'Trading partners': Infinity,
  'Family spending': 1,
  'Staff pay': 1,
};

export interface LabelledGroup {
  /** Circular flow and Shared expenses come from the ordinary training data: one lap, once. */
  pattern: RingPattern | InnocentPattern | 'Circular flow' | 'Shared expenses';
  ring: boolean;
  variant: RingVariant | InnocentVariant | 'Subtle' | 'Obvious';
  memberIds: string[];
  transactionIds: string[];
}

export interface RingLabels extends TrainingLabels {
  groups: LabelledGroup[];
}

export interface RingDataConfig extends TrainingDataConfig {
  /** How many rings of each pattern, and how many of each innocent group. */
  groups?: number;
}

type Amount = PlannedPosting['amount'];
/** A payment by the group, timed from the moment the group starts. */
interface Step extends Omit<PlannedPosting, 'at' | 'event'> {
  after: number;
}

export function generateRingData({ groups: count = 2, ...config }: RingDataConfig) {
  const { seed } = config;
  const { id, customers, active, planned, scenarios, lookAlikes } = planTrainingBank({
    instances: 4,
    ...config,
  });
  const groups: LabelledGroup[] = [];
  for (const { typology, variant, participantIds, transactionIds } of scenarios) {
    if (typology !== 'Circular flow') continue;
    groups.push({
      pattern: typology,
      ring: true,
      variant,
      memberIds: participantIds,
      transactionIds,
    });
  }
  for (const { typology, participantIds, transactionIds } of lookAlikes) {
    if (typology !== 'Shared expenses') continue;
    groups.push({
      pattern: typology,
      ring: false,
      variant: 'One-off',
      memberIds: participantIds,
      transactionIds,
    });
  }

  // Nobody belongs to two groups, so every group has one right answer.
  const random = createRandom(seed, 'groups');
  const busy = new Set(groups.flatMap(({ memberIds }) => memberIds));
  const free = random.shuffle(active.filter((customer) => !busy.has(customer.id)));
  const take = (wanted: number, business: boolean) => {
    const found = free.filter((customer) => !business || runsBusiness(customer)).slice(0, wanted);
    if (found.length < wanted) {
      throw new RangeError('There are not enough customers for this many groups.');
    }
    for (const customer of found) free.splice(free.indexOf(customer), 1);
    return found;
  };
  const recruit = (pattern: RingPattern | InnocentPattern) => {
    const size = random.int(...SIZES[pattern]);
    const businesses = Math.min(size, BUSINESSES[pattern] ?? 0);
    return [...take(businesses, true), ...take(size - businesses, false)];
  };
  const add = (group: Omit<LabelledGroup, 'memberIds' | 'transactionIds'>, steps: Step[]) => {
    const event = { ...group, memberIds: [], transactionIds: [] };
    groups.push(event);
    const length = Math.max(...steps.map(({ after }) => after)) / DAY;
    const startDay =
      group.variant === 'Regular'
        ? random.between(0, 40)
        : random.between(35, TRAINING_DAYS - 1 - length);
    const nightOwls = random.chance(0.2);
    for (const { after, ...step } of steps) {
      const at = TRAINING_START + startDay * DAY + after;
      planned.push({ ...step, at: Math.round(nightOwls ? at : wakingHours(at)), event });
    }
  };

  for (const { ring, innocent } of GROUP_PATTERNS) {
    const ringVariants = random.shuffle(RING_VARIANTS);
    const innocentVariants = random.shuffle(INNOCENT_VARIANTS);
    for (let i = 0; i < count; i += 1) {
      const variant = ringVariants[i % ringVariants.length]!;
      add(
        { pattern: ring, ring: true, variant },
        planRing(ring, recruit(ring), variant, createRandom(seed, `${ring}-${i}`)),
      );
      const version = innocentVariants[i % innocentVariants.length]!;
      add(
        { pattern: innocent, ring: false, variant: version },
        planInnocentGroup(
          innocent,
          recruit(innocent),
          version === 'Regular',
          createRandom(seed, `${innocent}-${i}`),
        ),
      );
    }
  }

  const transactions = post(planned, id);
  // Someone without money on the day does not take part, so members are read from what happened.
  const owners = new Map(
    customers.flatMap(({ accounts, id: customer }) =>
      accounts.map((account) => [account, customer] as const),
    ),
  );
  const parties = new Map(
    transactions.map(({ id: key, source, target }) => [key, [source, target]] as const),
  );
  for (const group of groups) {
    const accounts = group.transactionIds.flatMap((key) => parties.get(key)!);
    group.memberIds = [...new Set(accounts.flatMap((account) => owners.get(account) ?? []))];
  }
  const involved = new Set([
    ...scenarios.flatMap(({ participantIds }) => participantIds),
    ...groups.flatMap(({ ring, memberIds }) => (ring ? memberIds : [])),
  ]);
  const labels: RingLabels = {
    version: RING_DATA_VERSION,
    seed,
    transactionCount: transactions.length,
    normalCustomers: customers.map((customer) => customer.id).filter((key) => !involved.has(key)),
    scenarios,
    lookAlikes,
    groups,
  };
  return { customers, transactions, labels };
}

const runsBusiness = ({ occupation }: TrainingCustomer) =>
  occupation === 'BUSINESS_OWNER' || occupation === 'SELF_EMPLOYED';

/** Anything due from 23:00 to 08:00 happens between 07:00 and 08:00 instead, in the same order. */
function wakingHours(at: number) {
  const night = (at - TRAINING_START + HOUR) % DAY;
  return night < 9 * HOUR ? at - night + 8 * HOUR + night / 9 : at;
}

/** Mostly small amounts, with some much larger ones. */
const spread = (random: Random, low: number, high: number) =>
  Math.exp(random.between(Math.log(low), Math.log(high)));

function createSteps(random: Random) {
  const steps: Step[] = [];
  const main = (customer: TrainingCustomer) => customer.accounts[0]!;
  // The stated purpose is no clue: rings and innocent groups give the same mix of reasons.
  const purpose = () => random.pick(['OTHER', 'OTHER', 'FAMILY', 'BILLS'] as const);
  const deposit = (after: number, customer: TrainingCustomer, amount: Amount) =>
    steps.push({ after, source: CASH, target: main(customer), amount, type: 'DEPOSIT' });
  return {
    steps,
    deposit,
    /** Puts in the money a payment needs, either just before it or well ahead of it. */
    fund: (after: number, customer: TrainingCustomer, amount: number) =>
      deposit(random.chance(0.6) ? after : after - random.between(5, 25) * DAY, customer, amount),
    send: (after: number, from: TrainingCustomer, to: TrainingCustomer, amount: Amount) =>
      steps.push({
        after,
        source: main(from),
        target: main(to),
        amount,
        type: 'TRANSFER',
        purpose: purpose(),
      }),
    payOut: (
      after: number,
      from: TrainingCustomer,
      amount: Amount,
      payee = externalAccount(random),
    ) =>
      steps.push({
        after,
        source: main(from),
        target: EXTERNAL,
        externalAccount: payee,
        amount,
        type: 'PAYMENT',
        purpose: purpose(),
      }),
    withdraw: (after: number, from: TrainingCustomer, amount: number) =>
      steps.push({
        after,
        source: main(from),
        target: CASH,
        amount: (balance) => Math.floor(Math.min(amount, balance) / 500) * 500,
        type: 'WITHDRAWAL',
      }),
  };
}

function planRing(
  pattern: RingPattern,
  members: TrainingCustomer[],
  variant: RingVariant,
  random: Random,
): Step[] {
  const { steps, fund, send, payOut, withdraw } = createSteps(random);
  const slow = variant === 'Slow';
  // Keeping waking hours can shorten a wait by up to 8 hours, so slow rings always wait 3 days.
  const wait = () => (slow ? random.between(80, 190) : spread(random, 0.5, 24)) * HOUR;
  /** Small rings keep every transfer under ₹10,000, among ordinary payments between friends. */
  const stake = (low: number, high: number) =>
    variant === 'Small' ? random.between(3_000, 9_500) : spread(random, low, high);
  /** Each person keeps a small share of what passes through. */
  const passOn = (amount: number) => amount * random.between(0.86, 0.98);
  const rounds = (most: number) => (slow ? random.int(1, 2) : random.int(2, most));
  const pause = () => random.between(1, 6) * DAY;
  /** Takes the money out of the bank, as cash or in up to three payments. */
  const leave = (after: number, from: TrainingCustomer, amount: number) => {
    if (random.chance(0.35)) return withdraw(after, from, amount);
    const parts = random.int(1, 3);
    for (let i = 0; i < parts; i += 1) payOut(after + i * 3 * HOUR, from, amount / parts);
  };
  let now = 0;
  switch (pattern) {
    case 'Collector network': {
      const [collector, ...helpers] = members as [TrainingCustomer, ...TrainingCustomer[]];
      for (let round = 0, total = rounds(4); round < total; round += 1) {
        let gathered = 0;
        let last = now;
        for (const helper of helpers) {
          // Everyone helps the first time. Later, some sit out.
          if (round > 0 && random.chance(0.15)) continue;
          const amount = stake(15_000, 200_000);
          const received = now + random.between(0, 20) * HOUR;
          const sent = received + wait();
          const passed = passOn(amount);
          fund(received, helper, amount);
          send(sent, helper, collector, passed);
          gathered += passed;
          last = Math.max(last, sent);
        }
        now = last + wait();
        leave(now, collector, passOn(gathered));
        now += pause();
      }
      return steps;
    }
    case 'Layered chain': {
      for (let round = 0, total = rounds(3); round < total; round += 1) {
        let amount = stake(25_000, 600_000);
        fund(now, members[0]!, amount);
        for (let i = 1; i < members.length; i += 1) {
          now += wait();
          amount = passOn(amount);
          send(now, members[i - 1]!, members[i]!, amount);
        }
        now += wait();
        leave(now, members.at(-1)!, passOn(amount));
        now += pause();
      }
      return steps;
    }
    case 'Repeating circle': {
      let amount = stake(25_000, 600_000);
      fund(now, members[0]!, amount);
      const laps = slow ? 2 : random.int(2, 4);
      for (let hop = 0; hop < laps * members.length; hop += 1) {
        const place = hop % members.length;
        if (hop > 0 && place === 0) now += pause() / 2;
        now += wait();
        amount *= random.between(0.92, 0.99);
        send(now, members[place]!, members[(place + 1) % members.length]!, amount);
      }
      return steps;
    }
    case 'Split and rejoin': {
      const [source, final, ...helpers] = members as [
        TrainingCustomer,
        TrainingCustomer,
        ...TrainingCustomer[],
      ];
      for (let round = 0, total = rounds(3); round < total; round += 1) {
        const parts = helpers.map(() => stake(12_000, 180_000));
        fund(
          now,
          source,
          parts.reduce((sum, part) => sum + part, 0),
        );
        now += wait();
        let gathered = 0;
        let last = now;
        for (const [i, helper] of helpers.entries()) {
          const received = now + random.between(0, 10) * HOUR;
          const sent = received + wait();
          const passed = passOn(parts[i]!);
          send(received, source, helper, parts[i]!);
          send(sent, helper, final, passed);
          gathered += passed;
          last = Math.max(last, sent);
        }
        now = last + wait();
        leave(now, final, passOn(gathered));
        now += pause();
      }
      return steps;
    }
    case 'Cash-out crew': {
      const [organiser, ...helpers] = members as [TrainingCustomer, ...TrainingCustomer[]];
      for (let round = 0, total = rounds(3); round < total; round += 1) {
        const parts = helpers.map(() => stake(10_000, 120_000));
        fund(
          now,
          organiser,
          parts.reduce((sum, part) => sum + part, 0),
        );
        now += wait();
        let last = now;
        for (const [i, helper] of helpers.entries()) {
          const received = now + random.between(0, 10) * HOUR;
          const taken = received + wait();
          send(received, organiser, helper, parts[i]!);
          withdraw(taken, helper, passOn(parts[i]!));
          last = Math.max(last, taken);
        }
        now = last + pause();
      }
      return steps;
    }
    case 'Fake trade': {
      // The same money goes round and round between businesses, looking like orders.
      let amount = stake(40_000, 600_000);
      let holder = members[0]!;
      fund(now, holder, amount);
      const hops = members.length + (slow ? random.int(1, 3) : random.int(3, 9));
      for (let hop = 1; hop <= hops; hop += 1) {
        const from = holder;
        const next = members[hop] ?? random.pick(members.filter((member) => member !== from));
        now += wait();
        amount *= random.between(0.9, 0.99);
        send(now, from, next, amount);
        holder = next;
      }
      return steps;
    }
  }
}

function planInnocentGroup(
  pattern: InnocentPattern,
  members: TrainingCustomer[],
  regular: boolean,
  random: Random,
): Step[] {
  const { steps, deposit, fund, send, payOut, withdraw } = createSteps(random);
  const hours = (low: number, high: number) => random.between(low, high) * HOUR;
  /** Nobody gives away more than they can spare. */
  const spare = (amount: number) => (balance: number) => Math.min(amount, balance * 0.6);
  const monthly = (run: (now: number, month: number) => void) => {
    for (let month = 0; month * 30 < TRAINING_DAYS; month += 1) {
      run(month * 30 * DAY + hours(0, 36), month);
    }
  };
  const [first, ...others] = members as [TrainingCustomer, ...TrainingCustomer[]];
  const payee = externalAccount(random);
  switch (pattern) {
    case 'Pooled costs': {
      if (regular) {
        // Flatmates pay one person, who pays the landlord.
        const share = random.between(4_000, 15_000);
        monthly((now) => {
          for (const friend of others) send(now + hours(0, 40), friend, first, spare(share));
          payOut(now + hours(42, 90), first, share * members.length, payee);
        });
        return steps;
      }
      // Relatives put their savings together for the deposit on a house.
      let total = 0;
      for (const relative of others) {
        const amount = spread(random, 40_000, 600_000);
        fund(0, relative, amount);
        send(hours(1, 60), relative, first, amount * random.between(0.9, 1));
        total += amount;
      }
      payOut(hours(62, 170), first, total * random.between(0.9, 1), payee);
      return steps;
    }
    case 'Family support': {
      // Someone supports a parent, who passes part of it to a son or daughter.
      const usual = random.between(8_000, 40_000);
      const kept = others.map(() => random.between(0.3, 0.85));
      const support = (start: number) => {
        let now = start;
        let amount = usual;
        for (const [i, relative] of others.entries()) {
          send(now, members[i]!, relative, spare(amount));
          now += hours(3, 60);
          amount *= kept[i]!;
        }
        payOut(now, members.at(-1)!, spare(amount), payee);
      };
      if (regular) {
        monthly(support);
        return steps;
      }
      // Once, almost all of it: a college fee that travels through the family.
      let amount = spread(random, 50_000, 500_000);
      let now = hours(1, 24);
      fund(0, first, amount);
      for (const [i, relative] of others.entries()) {
        send(now, members[i]!, relative, amount);
        now += hours(2, 96);
        amount *= random.between(0.92, 1);
      }
      payOut(now, members.at(-1)!, amount, payee);
      return steps;
    }
    case 'Friends fund': {
      if (regular) {
        // A savings club: every month everyone pays the member whose turn it is.
        const share = random.between(2_000, 15_000);
        monthly((now, month) => {
          const winner = members[month % members.length]!;
          for (const friend of members) {
            if (friend !== winner) send(now + hours(0, 48), friend, winner, spare(share));
          }
          if (random.chance(0.8)) {
            const pot = share * others.length;
            payOut(now + hours(50, 260), winner, pot * random.between(0.3, 1));
          }
        });
        return steps;
      }
      // Friends pay one person for a trip. The rest of the money goes back to some of them.
      const share = random.between(3_000, 25_000);
      for (const friend of others) send(hours(0, 72), friend, first, spare(share));
      payOut(hours(74, 170), first, share * others.length * random.between(0.7, 0.95), payee);
      for (const friend of others.slice(0, random.int(1, 3))) {
        send(hours(172, 300), first, friend, share * random.between(0.1, 0.5));
      }
      return steps;
    }
    case 'Family spending': {
      const [parent, ...relatives] = others as [TrainingCustomer, ...TrainingCustomer[]];
      if (regular) {
        // A parent hands out housekeeping money, and everyone uses the same shop.
        const budget = random.between(3_000, 12_000);
        monthly((now) => {
          for (const relative of relatives) {
            send(now + hours(0, 24), parent, relative, spare(budget));
            send(now + hours(26, 150), relative, first, spare(budget * random.between(0.6, 1)));
          }
        });
        return steps;
      }
      // A wedding: relatives are given money and each settles part of the caterer's bill.
      const parts = relatives.map(() => spread(random, 15_000, 200_000));
      const total = parts.reduce((sum, part) => sum + part, 0);
      fund(0, parent, total);
      for (const [i, relative] of relatives.entries()) {
        send(hours(1, 30), parent, relative, parts[i]!);
        send(hours(31, 150), relative, first, parts[i]! * random.between(0.8, 1));
      }
      payOut(hours(155, 300), first, total * random.between(0.4, 0.8));
      return steps;
    }
    case 'Staff pay': {
      if (regular) {
        // An owner pays the staff every month from the shop's takings.
        const wages = others.map(() => random.between(8_000, 28_000));
        const total = wages.reduce((sum, wage) => sum + wage, 0);
        monthly((now) => {
          deposit(now, first, total * random.between(0.9, 1.3));
          for (const [i, worker] of others.entries()) {
            const wage = wages[i]!;
            send(now + hours(2, 60), first, worker, wage);
            if (random.chance(0.7)) {
              withdraw(now + hours(61, 130), worker, wage * random.between(0.1, 0.7));
            }
          }
        });
        return steps;
      }
      // Helpers hired for one event are paid at once, and most take the money out as cash.
      const wages = others.map(() => spread(random, 4_000, 60_000));
      fund(
        0,
        first,
        wages.reduce((sum, wage) => sum + wage, 0),
      );
      for (const [i, worker] of others.entries()) {
        send(hours(1, 10), first, worker, wages[i]!);
        if (random.chance(0.85)) {
          withdraw(hours(11, 70), worker, wages[i]! * random.between(0.4, 0.97));
        }
      }
      return steps;
    }
    case 'Trading partners': {
      if (regular) {
        // Each business buys from the next one. The orders do not depend on each other.
        for (const [i, buyer] of members.entries()) {
          const usual = spread(random, 10_000, 100_000);
          for (let day = random.between(0, 10); day < TRAINING_DAYS; day += random.between(5, 20)) {
            const order = random.around(usual, 0.4);
            send(day * DAY, buyer, members[(i + 1) % members.length]!, spare(order));
          }
        }
        return steps;
      }
      // One large order: each business pays the next for its part of the work.
      let amount = spread(random, 60_000, 600_000);
      let now = hours(1, 20);
      fund(0, first, amount);
      for (const [i, supplier] of others.entries()) {
        send(now, members[i]!, supplier, amount);
        now += hours(4, 110);
        amount *= random.between(0.55, 0.92);
      }
      payOut(now, members.at(-1)!, amount, payee);
      return steps;
    }
  }
}
