import { createRandom } from './random';
import { generateRingData, type LabelledGroup, type RingDataConfig } from './ring-data';
import {
  findRings,
  RING_FINDER_SETTINGS,
  type RingFinderSettings,
  type RingPayment,
} from './ring-finder';
import { TRAINING_START } from './training-data';
import { trainingRuleScores } from './training-rules';

/**
 * Compares the ring finder with two simple methods on simulated banks. The plan and the results
 * are in docs/ring-finder-results.md. Never opens a database.
 */
const DAY = 86_400_000;
/** The investigator reviews the list at the end of days 60, 90, 120, 150 and 180. */
export const REVIEWS = [60, 90, 120, 150, 180].map((day) => TRAINING_START + day * DAY);
/** How many new groups the investigator has time to open at each review. */
export const GROUPS_PER_REVIEW = 4;
/** Two groups are the same if they share at least half of all their members. */
const SAME = 0.5;

export interface RingBank {
  payments: RingPayment[];
  alerts: { customerId: string; at: number; score: number }[];
  /** The answers, with the moment each member's part began. */
  groups: (Pick<LabelledGroup, 'pattern' | 'ring' | 'variant'> & {
    joinedAt: Map<string, number>;
  })[];
}
/**
 * Returns groups of customers, most suspicious first, using only what happened before `asOf`.
 * It is never given the answers.
 */
export type RingMethod = (bank: Omit<RingBank, 'groups'>, asOf: number) => string[][];

export function makeRingBank(seed: string, size: Omit<RingDataConfig, 'seed'> = {}): RingBank {
  const { customers, transactions, labels } = generateRingData({ ...size, seed });
  const owners = Object.fromEntries(
    customers.flatMap(({ accounts, id }) => accounts.map((account) => [account, id])),
  );
  const payments = transactions.map(({ id, at, amountPaise, type, source, target, payroll }) => ({
    id,
    at,
    amountPaise,
    type,
    from: owners[source],
    to: owners[target],
    payroll,
  }));
  const byId = new Map(payments.map((payment) => [payment.id, payment]));
  const history = {
    generatorVersion: labels.version,
    owners,
    profiles: Object.fromEntries(customers.map((customer) => [customer.id, customer])),
    transactions,
  };
  return {
    payments,
    alerts: trainingRuleScores(history, '2026-01-01')
      .filter(({ alert }) => alert)
      .map(({ customer_id, day, score }) => ({
        customerId: customer_id,
        at: Date.parse(`${day}T00:00:00+05:30`),
        score,
      })),
    groups: labels.groups.map(({ pattern, ring, variant, transactionIds }) => {
      const joinedAt = new Map<string, number>();
      for (const id of transactionIds) {
        const { at, from, to } = byId.get(id)!;
        for (const member of [from, to]) {
          if (member && !joinedAt.has(member)) joinedAt.set(member, at);
        }
      }
      return { pattern, ring, variant, joinedAt };
    }),
  };
}

export interface ReviewResult {
  opened: number;
  /** Positions of the rings found, in the bank's list of groups. */
  found: number[];
  /** Groups opened that turned out to be innocent, such as a family paying for a wedding. */
  innocent: number;
  /** Groups opened that match neither a ring nor an innocent group. */
  unrelated: number;
  /** Members of the rings found, and how many of them had never had an alert. */
  members: number;
  membersWithoutAlert: number;
}

/** Plays an investigator who opens the highest new groups on a method's list at every review. */
export function reviewBank(bank: RingBank, method: RingMethod): ReviewResult {
  const opened: string[][] = [];
  const found = new Set<number>();
  const result = { innocent: 0, unrelated: 0, members: 0, membersWithoutAlert: 0 };
  for (const asOf of REVIEWS) {
    let left = GROUPS_PER_REVIEW;
    for (const group of method(bank, asOf)) {
      if (left === 0) break;
      if (opened.some((earlier) => overlap(earlier, group) >= SAME)) continue;
      opened.push(group);
      left -= 1;
      const match = matchOf(bank, group, asOf);
      const answer = bank.groups[match];
      if (!answer) result.unrelated += 1;
      else if (!answer.ring) result.innocent += 1;
      else if (!found.has(match)) {
        found.add(match);
        const members = group.filter((member) => answer.joinedAt.has(member));
        const alerted = new Set(
          bank.alerts.flatMap(({ customerId, at }) => (at < asOf ? customerId : [])),
        );
        result.members += members.length;
        result.membersWithoutAlert += members.filter((member) => !alerted.has(member)).length;
      }
    }
  }
  return { opened: opened.length, found: [...found], ...result };
}

/** The position of the bank's group that this one matches, or -1. */
function matchOf(bank: RingBank, group: string[], asOf: number) {
  return bank.groups.findIndex(({ joinedAt }) => {
    const active = [...joinedAt].flatMap(([member, at]) => (at < asOf ? member : []));
    return active.length >= 3 && overlap(active, group) >= SAME;
  });
}

/** Where each strength shown in the app begins: weak, fair, strong and very strong. */
export const STRENGTHS = [1, 3, 5, 10];

/**
 * Counts how many of the finder's groups of each strength were real rings. Every group on its list
 * counts, not only the ones an investigator has time for, and only when it first appears.
 */
export function countStrengths(bank: RingBank, find = findRings) {
  const counts = STRENGTHS.map((from) => ({ from, groups: 0, rings: 0 }));
  const seen: string[][] = [];
  for (const asOf of REVIEWS) {
    for (const { memberIds, strength } of find(bank.payments, asOf)) {
      if (seen.some((earlier) => overlap(earlier, memberIds) >= SAME)) continue;
      seen.push(memberIds);
      const count = counts.findLast(({ from }) => strength >= from)!;
      count.groups += 1;
      count.rings += Number(bank.groups[matchOf(bank, memberIds, asOf)]?.ring ?? false);
    }
  }
  return counts;
}

/** Members in both groups, as a share of everyone in either. */
function overlap(a: string[], b: string[]) {
  const shared = a.filter((member) => b.includes(member)).length;
  return shared / (a.length + b.length - shared);
}

export interface SimpleSettings {
  /** How many of the two customers must have an alert before a transfer links them. */
  alertsNeeded: 0 | 1 | 2;
  lookBackDays: number;
  leastPaise: number;
  rankBy: 'money' | 'alert score' | 'alert days';
  mostMembers: number;
}
/** The best simple methods on the practice banks, without alerts and with them. */
export const LARGE_TRANSFERS: SimpleSettings = {
  alertsNeeded: 0,
  lookBackDays: 90,
  leastPaise: 20_000_00,
  rankBy: 'money',
  mostMembers: 8,
};
export const JOINED_ALERTS: SimpleSettings = {
  alertsNeeded: 2,
  lookBackDays: 60,
  leastPaise: 30_000_00,
  rankBy: 'alert score',
  mostMembers: 8,
};

export const ringFinder =
  (settings: RingFinderSettings = RING_FINDER_SETTINGS): RingMethod =>
  ({ payments }, asOf) =>
    findRings(payments, asOf, settings).map(({ memberIds }) => memberIds);

interface Link {
  members: [string, string];
  paise: number;
}

/** Links customers who sent each other large transfers, and takes the groups this makes. */
export const simpleMethod =
  (settings: SimpleSettings): RingMethod =>
  ({ payments, alerts }, asOf) => {
    const since = asOf - settings.lookBackDays * DAY;
    const scores = new Map<string, number>();
    const alertDays = new Map<string, number>();
    for (const { customerId, at, score } of alerts) {
      if (at < since || at >= asOf) continue;
      scores.set(customerId, Math.max(scores.get(customerId) ?? 0, score));
      alertDays.set(customerId, (alertDays.get(customerId) ?? 0) + 1);
    }
    const links = new Map<string, Link>();
    for (const { at, amountPaise, from, to } of payments) {
      if (at < since || at >= asOf || amountPaise < settings.leastPaise) continue;
      if (!from || !to || from === to) continue;
      if (Number(scores.has(from)) + Number(scores.has(to)) < settings.alertsNeeded) continue;
      const members: [string, string] = from < to ? [from, to] : [to, from];
      const link = links.get(members.join()) ?? { members, paise: 0 };
      link.paise += amountPaise;
      links.set(members.join(), link);
    }
    const strength = (group: Link[], members: string[]) => {
      if (settings.rankBy === 'money') return group.reduce((sum, { paise }) => sum + paise, 0);
      const values = settings.rankBy === 'alert score' ? scores : alertDays;
      return members.reduce((sum, member) => sum + (values.get(member) ?? 0), 0);
    };
    return connect([...links.values()], settings.mostMembers)
      .map((group) => {
        const members = membersOf(group);
        return { members, strength: strength(group, members) };
      })
      .sort((a, b) => b.strength - a.strength)
      .map(({ members }) => members);
  };

const membersOf = (links: Link[]) => [...new Set(links.flatMap(({ members }) => members))];

/** Connected groups of three or more. Large ones lose their smallest links until they come apart. */
function connect(links: Link[], mostMembers: number): Link[][] {
  const groupOf = new Map<string, { links: Link[]; members: string[] }>();
  for (const link of links) {
    const [a, b] = link.members.map(
      (member) => groupOf.get(member) ?? { links: [], members: [member] },
    ) as [{ links: Link[]; members: string[] }, { links: Link[]; members: string[] }];
    const [large, small] = a.members.length >= b.members.length ? [a, b] : [b, a];
    if (large !== small) {
      large.links.push(...small.links);
      large.members.push(...small.members);
    }
    large.links.push(link);
    for (const member of small === large ? link.members : [...small.members, ...link.members]) {
      groupOf.set(member, large);
    }
  }
  return [...new Set(groupOf.values())].flatMap((group) => {
    if (group.members.length < 3) return [];
    if (group.members.length <= mostMembers) return [group.links];
    const smallest = group.links.reduce((least, { paise }) => Math.min(least, paise), Infinity);
    return connect(
      group.links.filter(({ paise }) => paise > smallest),
      mostMembers,
    );
  });
}

/** The average gain per bank and its 95% interval, from drawing the banks again and again. */
export function gainPerBank(finder: number[], other: number[]) {
  const gains = finder.map((found, bank) => found - other[bank]!);
  const random = createRandom('ring-finder', 'bootstrap');
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const draws = Array.from({ length: 10_000 }, () => mean(gains.map(() => random.pick(gains))));
  draws.sort((a, b) => a - b);
  return { gains, average: mean(gains), interval: [draws[249]!, draws[9_749]!] as const };
}

/** The methods compared in the final test. */
export const METHODS = {
  finder: ringFinder(),
  largeTransfers: simpleMethod(LARGE_TRANSFERS),
  joinedAlerts: simpleMethod(JOINED_ALERTS),
};
export type MethodName = keyof typeof METHODS;

export interface BankScore {
  seed: string;
  /** Every ring in the bank, by its position in the bank's list of groups. */
  rings: { position: number; pattern: string; version: string }[];
  results: Record<MethodName, ReviewResult>;
}

export function scoreBank(seed: string): BankScore {
  const bank = makeRingBank(seed);
  return {
    seed,
    rings: ringsOf(bank),
    results: {
      finder: reviewBank(bank, METHODS.finder),
      largeTransfers: reviewBank(bank, METHODS.largeTransfers),
      joinedAlerts: reviewBank(bank, METHODS.joinedAlerts),
    },
  };
}

export const ringsOf = ({ groups }: Pick<RingBank, 'groups'>) =>
  groups.flatMap(({ pattern, ring, variant }, position) =>
    ring ? { position, pattern, version: pattern === 'Circular flow' ? 'One lap' : variant } : [],
  );

/** Adds up the banks and applies the pass mark, which was fixed before the test banks were made. */
export function summarise(scores: BankScore[]) {
  const total = (name: MethodName, of: (result: ReviewResult) => number) =>
    scores.reduce((sum, { results }) => sum + of(results[name]), 0);
  const count = (name: MethodName, key: 'pattern' | 'version') => {
    const counts: Record<string, { rings: number; found: number }> = {};
    for (const { rings, results } of scores) {
      for (const ring of rings) {
        const row = (counts[ring[key]] ??= { rings: 0, found: 0 });
        row.rings += 1;
        row.found += Number(results[name].found.includes(ring.position));
      }
    }
    return counts;
  };
  const method = (name: MethodName) => ({
    found: total(name, ({ found }) => found.length),
    opened: total(name, ({ opened }) => opened),
    innocent: total(name, ({ innocent }) => innocent),
    unrelated: total(name, ({ unrelated }) => unrelated),
    members: total(name, ({ members }) => members),
    membersWithoutAlert: total(name, ({ membersWithoutAlert }) => membersWithoutAlert),
    byVersion: count(name, 'version'),
    byPattern: count(name, 'pattern'),
  });
  const gainOver = (name: MethodName) =>
    gainPerBank(
      scores.map(({ results }) => results.finder.found.length),
      scores.map(({ results }) => results[name].found.length),
    );
  const methods = {
    finder: method('finder'),
    largeTransfers: method('largeTransfers'),
    joinedAlerts: method('joinedAlerts'),
  };
  const gains = {
    largeTransfers: gainOver('largeTransfers'),
    joinedAlerts: gainOver('joinedAlerts'),
  };
  const passMark = {
    beatsLargeTransfers: gains.largeTransfers.interval[0] > 0,
    beatsJoinedAlerts: gains.joinedAlerts.interval[0] > 0,
    opensNoMoreInnocentGroups: methods.finder.innocent <= methods.largeTransfers.innocent,
  };
  return {
    rings: scores.reduce((sum, { rings }) => sum + rings.length, 0),
    passed: Object.values(passMark).every(Boolean),
    passMark,
    gains,
    methods,
  };
}
