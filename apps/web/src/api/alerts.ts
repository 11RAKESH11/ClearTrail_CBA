import type { RiskLevel, TransactionType } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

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

export interface UnusualDay {
  day: string;
  percentile: number;
  modelVersion: string;
  scoredAt: string;
  reasons: { fact: string; value: number | null; typical: number; effect: number }[];
}

export interface AlertDetail {
  alert: AlertItem & { unusual?: UnusualDay | null };
  evaluations: AlertEvaluation[];
  results: AlertRuleResult[];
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
