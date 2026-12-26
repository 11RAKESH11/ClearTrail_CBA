import type { RiskLevel } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

/** Two dates in Indian time. Both days belong to the period. */
export interface Period {
  from: string;
  to: string;
}

export type Scope = 'all' | 'mine';

const DAY_MS = 86_400_000;
export const LONGEST_PERIOD = 366;

export const daysIn = ({ from, to }: Period) => (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;

/** Dates can come from an address that somebody typed, so they need not make sense. */
export function isPossible(period: Period) {
  const days = daysIn(period);
  return days >= 1 && days <= LONGEST_PERIOD;
}

interface PeriodFigures {
  transactions: number;
  transactionValuePaise: number;
  alertsCreated: number;
  dispositionMedianSeconds: number | null;
}

export interface DayFigures {
  day: string;
  transactions: number;
  valuePaise: number;
  alerts: number;
}

/** Weekday 1 is Monday. A part of the day is four hours long, and part 0 starts at midnight. */
export interface BusyTime {
  weekday: number;
  part: number;
  transactions: number;
  valuePaise: number;
}

export interface Activity extends PeriodFigures {
  totalCustomers: number;
  transactionsEvaluated: number;
  alertRate: number | null;
  alertsClosed: number;
  falsePositives: number;
  falsePositiveShare: number | null;
  confirmed: number;
  inconclusive: number;
  suspiciousTransactions: number;
  warnedPayments: number;
  stoppedPayments: number;
  alertsByLevel: Record<RiskLevel, number>;
  daily: DayFigures[];
  /** The same figures for the period of the same length that ended when this one started. */
  periodBefore: PeriodFigures;
  busyTimes: BusyTime[];
  /** Rule codes, and REPORTED for what customers told the bank. An alert can have several. */
  alertReasons: { code: string; alerts: number }[];
}

export interface Operations {
  openAlerts: Record<RiskLevel, number>;
  alertAgeMedianSeconds: number | null;
  alertAgeP90Seconds: number | null;
  customerRatings: Record<'LOW' | 'MEDIUM' | 'HIGH', number>;
  frozenAccounts: { debit: number; full: number };
  unassignedAlerts: number;
  workload: { id: string; fullName: string; openAlerts: number; openCases: number }[];
}

export interface Evaluation {
  evaluationLagP95Seconds: number | null;
  pendingEvaluations: number;
}

interface Sections {
  activity: Activity;
  operations: Operations;
  evaluation: Evaluation;
}

export function useOverview<S extends keyof Sections>(section: S, period: Period, scope: Scope) {
  const { id } = useUser();
  const params = new URLSearchParams({ ...period, scope, section });
  return useQuery({
    queryKey: ['dashboard-overview', id, params.toString()],
    queryFn: () => api<Sections[S]>(`/analytics/overview?${params}`),
  });
}

/**
 * Adds the days up into stretches of the given length. The last stretch ends on the last day, so
 * the first one can be shorter.
 */
export function addUp(daily: DayFigures[], length: number) {
  const stretches: (Period & Omit<DayFigures, 'day'> & { days: number })[] = [];
  for (let end = daily.length; end > 0; end -= length) {
    const days = daily.slice(Math.max(0, end - length), end);
    const sum = (key: 'transactions' | 'valuePaise' | 'alerts') =>
      days.reduce((total, day) => total + day[key], 0);
    stretches.unshift({
      from: days[0]!.day,
      to: days.at(-1)!.day,
      days: days.length,
      transactions: sum('transactions'),
      valuePaise: sum('valuePaise'),
      alerts: sum('alerts'),
    });
  }
  return stretches;
}
