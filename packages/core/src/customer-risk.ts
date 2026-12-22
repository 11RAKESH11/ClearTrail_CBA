import type { OccupationCode } from './occupations';

export const CUSTOMER_RISK_RATINGS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type CustomerRiskRating = (typeof CUSTOMER_RISK_RATINGS)[number];

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 19_800_000;

/** A sortable day number for the Asia/Kolkata business calendar. */
export function istDay(timestampMs: number): number {
  return Math.floor((timestampMs + IST_OFFSET_MS) / DAY_MS);
}

const occupationPoints: Record<OccupationCode, number> = {
  SALARIED: 0,
  SELF_EMPLOYED: 1,
  BUSINESS_OWNER: 2,
  STUDENT: 0,
  RETIRED: 0,
  HOMEMAKER: 0,
  OTHER: 1,
};

export interface CustomerRiskInput {
  occupationCode: OccupationCode;
  accountOpenedAtMs: number;
  declaredMonthlyTurnoverPaise: number;
  asOfMs: number;
  latestSuspiciousCaseAtMs?: number | null;
}

export interface CustomerRiskFactor {
  factor: 'OCCUPATION' | 'ACCOUNT_AGE' | 'DECLARED_MONTHLY_TURNOVER' | 'SUSPICIOUS_SIMULATED_CASE';
  observed: string | number | null;
  points: number;
}

function oneYearEarlier(timestampMs: number): number {
  const local = new Date(timestampMs + IST_OFFSET_MS);
  const year = local.getUTCFullYear() - 1;
  const month = local.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  local.setUTCFullYear(year, month, Math.min(local.getUTCDate(), lastDay));
  return local.getTime() - IST_OFFSET_MS;
}

export function calculateCustomerRisk(input: CustomerRiskInput): {
  rating: CustomerRiskRating;
  totalPoints: number;
  factors: CustomerRiskFactor[];
} {
  const ageDays = istDay(input.asOfMs) - istDay(input.accountOpenedAtMs);
  const lastCase = input.latestSuspiciousCaseAtMs ?? null;
  const recentCase =
    lastCase !== null && lastCase > oneYearEarlier(input.asOfMs) && lastCase <= input.asOfMs;
  const factors: CustomerRiskFactor[] = [
    {
      factor: 'OCCUPATION',
      observed: input.occupationCode,
      points: occupationPoints[input.occupationCode],
    },
    { factor: 'ACCOUNT_AGE', observed: ageDays, points: ageDays >= 0 && ageDays < 90 ? 1 : 0 },
    {
      factor: 'DECLARED_MONTHLY_TURNOVER',
      observed: input.declaredMonthlyTurnoverPaise,
      points: input.declaredMonthlyTurnoverPaise > 100_000_000 ? 1 : 0,
    },
    { factor: 'SUSPICIOUS_SIMULATED_CASE', observed: lastCase, points: recentCase ? 3 : 0 },
  ];
  const totalPoints = factors.reduce((sum, factor) => sum + factor.points, 0);
  const rating = totalPoints >= 4 ? 'HIGH' : totalPoints >= 2 ? 'MEDIUM' : 'LOW';
  return { rating, totalPoints, factors };
}
