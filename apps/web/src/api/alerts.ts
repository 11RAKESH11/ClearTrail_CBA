import {
  PAYMENT_REPORTED,
  RULE_CATALOGUE,
  type RiskLevel,
  type TransactionType,
} from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';
import type { ReportedPayment } from './paymentReports';
import type { SeenWarning } from './paymentWarnings';

export const ALERT_STATUSES = {
  NEW: 'New',
  IN_REVIEW: 'In review',
  PENDING_APPROVAL: 'Pending approval',
  ESCALATED: 'Escalated',
  CLOSED: 'Closed',
} as const;

export const DISPOSITIONS = {
  FALSE_POSITIVE: 'False positive',
  INCONCLUSIVE: 'Inconclusive',
  CONFIRMED_SIMULATED: 'Confirmed (simulated)',
} as const;

export const RESTRICTION_STATES = {
  NONE: 'Unrestricted',
  DEBIT: 'Debit freeze',
  FULL: 'Full freeze',
} as const;

export type AlertStatus = keyof typeof ALERT_STATUSES;
export type Disposition = keyof typeof DISPOSITIONS;
export type RestrictionState = keyof typeof RESTRICTION_STATES;

export interface AlertItem {
  id: string;
  customerId: string;
  customerName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  status: AlertStatus;
  level: RiskLevel;
  score: number;
  ruleCodes: string[];
  /** A customer reported a payment that this alert is about. */
  reported: boolean;
  disposition: Disposition | null;
  rationale: string | null;
  previousAlertId: string | null;
  createdAt: string;
  lastActivityAt: string;
  closedAt: string | null;
  version: number;
  /** Advisory model score, from 0 to 100. Empty until the day has been scored. */
  unusualPercentile?: number | null;
}

const ruleNames = new Map<string, string>(RULE_CATALOGUE.map(({ code, name }) => [code, name]));
export const ruleName = (code: string) => ruleNames.get(code) ?? code;

/** Why an alert was raised, in a few words. What a customer said comes before what rules found. */
export function alertReasons({ reported, ruleCodes }: Pick<AlertItem, 'reported' | 'ruleCodes'>) {
  const rules = ruleCodes.map(ruleName);
  return (reported ? [PAYMENT_REPORTED, ...rules] : rules).join(' · ');
}

export interface UnusualDay {
  day: string;
  percentile: number;
  modelVersion: string;
  scoredAt: string;
  reasons: { fact: string; value: number | null; typical: number; effect: number }[];
}

export interface AlertDetail {
  alert: AlertItem & { unusual?: UnusualDay | null };
  reports: ReportedPayment[];
  evaluations: AlertEvaluation[];
  results: AlertRuleResult[];
  /** Warnings that payers saw before these payments. */
  warnings: SeenWarning[];
  timeline: { id: string; type: TransactionType; amountPaise: number; postedAt: string }[];
  timelineTruncated: boolean;
  related: Pick<AlertItem, 'id' | 'level' | 'score' | 'status' | 'createdAt'>[];
  accounts: AlertAccount[];
  latestDisposition: {
    status: 'PENDING' | 'APPROVED' | 'RETURNED' | 'CANCELLED';
    reason: string;
    decisionReason: string | null;
  } | null;
  relatedCase: { id: string; number: string } | null;
}

export interface AlertEvaluation {
  id: string;
  transactionId: string;
  rawPoints: number;
  score: number;
  contextPoints: number;
  level: RiskLevel;
  floor: RiskLevel | null;
  riskContext: { risk?: string };
  engineVersion: string;
  evaluatedAt: string;
  postedAt: string;
  amountPaise: number;
  transactionType: TransactionType;
}

export interface AlertRuleResult {
  evaluationId: string;
  code: string;
  name: string;
  description: string;
  version: number;
  matched: boolean;
  observed: Record<string, unknown>;
  threshold: Record<string, unknown>;
  points: number;
  floor: RiskLevel | null;
  policy: 'ALWAYS' | 'BY_SCORE';
  contributingTransactionIds: string[];
  checklist: string[];
}

export interface AlertAccount {
  id: string;
  type: 'CURRENT' | 'SAVINGS';
  number: string;
  restriction: RestrictionState;
}

interface Assignee {
  id: string;
  fullName: string;
}

export function useAlertAssignees(enabled = true) {
  const user = useUser();
  return useQuery({
    queryKey: ['alert-assignees', user.id],
    queryFn: () => api<{ items: Assignee[] }>('/alerts/assignees'),
    enabled,
  });
}

export const istDate = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

const relativeTime = new Intl.RelativeTimeFormat('en-IN');

/** How long ago something happened, in full minutes, hours or days. */
export function timeAgo(date: string): string {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? relativeTime.format(-hours, 'hour')
    : relativeTime.format(-Math.floor(hours / 24), 'day');
}
