import type { TransactionType } from '@cleartrail/core';

/**
 * The fraud ring finder: groups of customers who pass the same money along.
 *
 * 1. Hand-overs. Money reaches someone, and most of it soon leaves again. This also happens by
 *    accident, so each one is weighed by how unlikely it is for that person, given how often they
 *    make payments of that type and size anyway.
 * 2. Trails. The payment that ends one hand-over can start the next, so the money is followed from
 *    person to person.
 * 3. Groups. Trails that pass through the same person at about the same time belong together.
 *
 * It reads payments only. It never sees alerts, scores or a simulated bank's answers, and it
 * changes nothing: a group is a suggestion for an investigator to look at.
 */
export const RING_FINDER_VERSION = 'ring-finder-1.0';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Chosen on the practice banks. docs/ring-finder-results.md explains how. */
export const RING_FINDER_SETTINGS = {
  /** How far back to look for money coming in. */
  lookBackDays: 60,
  /** The longest anyone may keep the money before passing it on. */
  longestWaitDays: 9,
  /** The least share that must be passed on. People in a ring often keep a small cut. */
  leastPassedOn: 0.8,
  /** How many days of the average customer's habits are mixed into each person's own. */
  habitDays: 30,
  /** A hand-over counts if it had at most this chance of being an accident. */
  handoverChance: 0.05,
  /** A whole trail must be less likely than this to be an accident. */
  trailChance: 0.0005,
  /** Trails through the same person belong together if they are at most this many days apart. */
  joinDays: 7,
  /** Larger groups are split, because nobody can review them. */
  mostMembers: 10,
  /** Weaker groups are left out. */
  leastStrength: 1,
};
export type RingFinderSettings = typeof RING_FINDER_SETTINGS;

export interface RingPayment {
  id: string;
  at: number;
  amountPaise: number;
  /** A transfer stays in this bank, a payment leaves it, and a withdrawal is cash. */
  type: TransactionType;
  /** The customer who paid. Empty when the money came from cash or another bank. */
  from?: string | undefined;
  /** The customer who was paid. Empty when the money left as cash or went to another bank. */
  to?: string | undefined;
  payroll?: boolean | undefined;
}

export interface Handover {
  customerId: string;
  received: RingPayment;
  passedOn: RingPayment;
  /** 1 means one chance in ten of being an accident, 2 means one in a hundred, and so on. */
  evidence: number;
}

/** The same money, followed from person to person. */
export interface Trail {
  handovers: Handover[];
  /** In the order the money reached them. */
  memberIds: string[];
  evidence: number;
  startedAt: number;
  endedAt: number;
}

export interface RingGroup {
  memberIds: string[];
  /** The evidence of all its trails, beyond what each needed to count. */
  strength: number;
  trails: Trail[];
}

/** Finds groups using only payments made before the given time, strongest first. */
export function findRings(
  payments: RingPayment[],
  asOf: number,
  settings: RingFinderSettings = RING_FINDER_SETTINGS,
): RingGroup[] {
  const earlier = payments
    .filter(({ at, from, to }) => at < asOf && from !== to)
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const trails = followTrails(findHandovers(earlier, asOf, settings), settings);
  return joinTrails(trails, evidenceFor(settings.trailChance), settings)
    .filter(({ strength }) => strength >= settings.leastStrength)
    .sort((a, b) => b.strength - a.strength);
}

const evidenceFor = (chance: number) => -Math.log10(chance);

function findHandovers(
  payments: RingPayment[],
  asOf: number,
  settings: RingFinderSettings,
): Handover[] {
  const arrived = new Map<string, RingPayment[]>();
  const paid = new Map<string, RingPayment[]>();
  for (const payment of payments) {
    const { from, to } = payment;
    if (from) append(paid, from, payment);
    // Everyone spends from their salary, so it says nothing about passing money on.
    if (to && !payment.payroll) append(arrived, to, payment);
  }
  const all = [...paid.values()].flat();
  const firstAt = all.reduce((first, { at }) => Math.min(first, at), asOf);
  const customerDays = (paid.size * (asOf - firstAt)) / DAY;
  const amounts = new Map(
    [...new Set(all.map(({ type }) => type))].map((type) => {
      const sameType = all.filter((payment) => payment.type === type);
      return [type, Float64Array.from(sameType, ({ amountPaise }) => amountPaise).sort()] as const;
    }),
  );

  const handovers: Handover[] = [];
  for (const [customerId, incoming] of arrived) {
    const outgoing = paid.get(customerId);
    if (!outgoing) continue;
    const candidates: Handover[] = [];
    for (const received of incoming) {
      if (received.at < asOf - settings.lookBackDays * DAY) continue;
      const most = received.amountPaise;
      const least = most * settings.leastPassedOn;
      const similar = outgoing.filter(
        ({ amountPaise }) => amountPaise >= least && amountPaise <= most,
      );
      for (const passedOn of similar) {
        const waited = passedOn.at - received.at;
        if (waited <= 0 || waited > settings.longestWaitDays * DAY) continue;
        // Cash in and out of one person's account links nobody.
        if (!received.from && !passedOn.to) continue;
        // How often would this person make such a payment anyway? Judged by their own past, and by
        // the average customer while there is little of it.
        const sameType = amounts.get(passedOn.type)!;
        const average =
          (countBelow(sameType, most + 1) - countBelow(sameType, least)) / customerDays;
        const own = similar.filter(({ at, type }) => at < received.at && type === passedOn.type);
        const daysSeen = Math.max(0, received.at - outgoing[0]!.at) / DAY;
        const perDay =
          (own.length + settings.habitDays * average) / (daysSeen + settings.habitDays);
        const chance = -Math.expm1((-perDay * Math.max(HOUR, waited)) / DAY);
        candidates.push({ customerId, received, passedOn, evidence: evidenceFor(chance) });
      }
    }
    // A payment can be matched only once, so the least likely accidents choose first.
    const used = new Set<RingPayment>();
    for (const handover of candidates.sort((a, b) => b.evidence - a.evidence)) {
      if (handover.evidence < evidenceFor(settings.handoverChance)) break;
      if (used.has(handover.received) || used.has(handover.passedOn)) continue;
      used.add(handover.received).add(handover.passedOn);
      handovers.push(handover);
    }
  }
  return handovers;
}

function followTrails(handovers: Handover[], { handoverChance }: RingFinderSettings): Trail[] {
  const next = new Map(handovers.map((handover) => [handover.received, handover]));
  const continued = new Set(handovers.map(({ passedOn }) => passedOn));
  return handovers
    .filter(({ received }) => !continued.has(received))
    .map((first) => {
      const steps = [first];
      for (let step = next.get(first.passedOn); step; step = next.get(step.passedOn)) {
        steps.push(step);
      }
      const people = [
        first.received.from,
        ...steps.flatMap(({ customerId, passedOn }) => [customerId, passedOn.to]),
      ];
      return {
        handovers: steps,
        memberIds: [...new Set(people.filter((person) => person !== undefined))],
        // A longer trail had more ways to arise by accident, so each further step must earn its place.
        evidence:
          steps.reduce((sum, { evidence }) => sum + evidence, 0) -
          (steps.length - 1) * evidenceFor(handoverChance),
        startedAt: first.received.at,
        endedAt: steps.at(-1)!.passedOn.at,
      };
    });
}

function joinTrails(trails: Trail[], needed: number, settings: RingFinderSettings): RingGroup[] {
  const belongTogether = (a: Trail, b: Trail) =>
    Math.max(a.startedAt, b.startedAt) - Math.min(a.endedAt, b.endedAt) <=
      settings.joinDays * DAY && a.memberIds.some((member) => b.memberIds.includes(member));
  let groups: Trail[][] = [];
  for (const trail of trails) {
    if (trail.evidence <= needed) continue;
    const touching = groups.filter((group) => group.some((other) => belongTogether(trail, other)));
    groups = [...groups.filter((group) => !touching.includes(group)), [...touching.flat(), trail]];
  }
  return groups.flatMap((group) => {
    const memberIds = [...new Set(group.flatMap((trail) => trail.memberIds))];
    if (memberIds.length < 3) return [];
    // Too many people hang together: ask for stronger trails until the group comes apart.
    if (memberIds.length > settings.mostMembers) return joinTrails(group, needed + 0.2, settings);
    const extra = group.map(({ evidence }) => evidence - evidenceFor(settings.trailChance));
    return [{ memberIds, strength: extra.reduce((sum, value) => sum + value, 0), trails: group }];
  });
}

function append<K, V>(lists: Map<K, V[]>, key: K, value: V) {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

/** How many of the sorted amounts are below the limit. */
function countBelow(sorted: Float64Array, limit: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
