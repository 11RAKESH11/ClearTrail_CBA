import type { RiskLevel, TransactionType } from '@cleartrail/core';
import type { AlertStatus } from './alerts';
import type { CaseStatus } from './cases';

export const RING_OUTCOMES = {
  SUSPICIOUS_SIMULATED: 'Suspicious (simulated)',
  NOT_SUSPICIOUS: 'Not suspicious',
  INCONCLUSIVE: 'Inconclusive',
} as const;
export type RingOutcome = keyof typeof RING_OUTCOMES;

/**
 * How often a group of each strength was a real ring in the practice banks. The counts are copied
 * from docs/ring-finder-strength.json, and a test checks that they match.
 */
export const RING_STRENGTHS = [
  { from: 10, label: 'Very strong', tone: 'danger', groups: 86, rings: 83 },
  { from: 5, label: 'Strong', tone: 'warning', groups: 77, rings: 64 },
  { from: 3, label: 'Fair', tone: 'info', groups: 32, rings: 18 },
  { from: 1, label: 'Weak', tone: 'neutral', groups: 76, rings: 24 },
] as const;

export const ringStrength = (strength: number) =>
  RING_STRENGTHS.find(({ from }) => strength >= from) ?? RING_STRENGTHS[3];

export interface RingItem {
  id: string;
  strength: number;
  /** Payments between the customers, and what they add up to. */
  payments: number;
  movedPaise: number;
  startedAt: string;
  endedAt: string;
  members: { customerId: string; name: string; hasAlert: boolean }[];
  toReview: boolean;
  outcome: RingOutcome | null;
  reviewerName: string | null;
  reviewedAt: string | null;
}

export interface RingMember {
  customerId: string;
  name: string;
  hasAlert: boolean;
  latestAlert: { id: string; level: RiskLevel; status: AlertStatus } | null;
  openCases: {
    id: string;
    number: string;
    status: CaseStatus;
    ownerId: string;
    /** True when the ring as it is now is already evidence in the case. */
    pinned: boolean;
  }[];
}

/** Money without a customer on one side is cash, or a payment to another bank. */
export interface RingPayment {
  id: string;
  type: Exclude<TransactionType, 'REFUND'>;
  amountPaise: number;
  postedAt: string;
  fromId: string | null;
  toId: string | null;
}

export interface RingHandover {
  trail: number;
  customerId: string;
  receivedId: string;
  passedOnId: string;
  evidence: number;
}

export interface RingDetail {
  ring: Pick<RingItem, 'id' | 'strength' | 'payments' | 'movedPaise' | 'startedAt' | 'endedAt'> & {
    finderVersion: string;
    foundAt: string;
    mergedInto: string | null;
    toReview: boolean;
    version: number;
  };
  /** In the order the money reached them. */
  members: RingMember[];
  handovers: RingHandover[];
  payments: RingPayment[];
  reviews: {
    id: string;
    /** Another ring's id when that ring has since become part of this one. */
    ringId: string;
    outcome: RingOutcome;
    reason: string;
    reviewerName: string;
    createdAt: string;
  }[];
}

/** What a case keeps when a ring is pinned to it. */
export type RingSnapshot = Pick<RingDetail, 'ring' | 'payments'> & {
  members: Pick<RingMember, 'customerId' | 'name' | 'hasAlert'>[];
};

export const ringNames = (members: { name: string }[]) =>
  new Intl.ListFormat('en-IN').format(members.map(({ name }) => name));
