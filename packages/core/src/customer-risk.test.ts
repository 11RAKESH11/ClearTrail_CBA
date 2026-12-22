import { expect, it } from 'vitest';
import { calculateCustomerRisk, istDay } from './customer-risk';

const MIDNIGHT_IST = Date.parse('2026-12-02T18:30:00Z');

it('counts BR-26 factors and exact threshold boundaries on IST dates', () => {
  const profile = {
    occupationCode: 'BUSINESS_OWNER',
    accountOpenedAtMs: MIDNIGHT_IST - 89 * 86_400_000,
    declaredMonthlyTurnoverPaise: 100_000_001,
    asOfMs: MIDNIGHT_IST,
  } as const;
  expect(istDay(MIDNIGHT_IST) - istDay(MIDNIGHT_IST - 1)).toBe(1);
  expect(calculateCustomerRisk(profile)).toMatchObject({ rating: 'HIGH', totalPoints: 4 });
  expect(
    calculateCustomerRisk({
      ...profile,
      accountOpenedAtMs: profile.accountOpenedAtMs - 1,
      declaredMonthlyTurnoverPaise: 100_000_000,
    }),
  ).toMatchObject({ rating: 'MEDIUM', totalPoints: 2 });
});

it('counts only suspicious simulated cases within the preceding 12 months', () => {
  const profile = {
    occupationCode: 'SALARIED',
    accountOpenedAtMs: MIDNIGHT_IST - 400 * 86_400_000,
    declaredMonthlyTurnoverPaise: 0,
    asOfMs: MIDNIGHT_IST,
  } as const;
  const boundary = Date.parse('2025-12-02T18:30:00Z');
  expect(
    calculateCustomerRisk({ ...profile, latestSuspiciousCaseAtMs: boundary }).totalPoints,
  ).toBe(0);
  expect(
    calculateCustomerRisk({ ...profile, latestSuspiciousCaseAtMs: boundary + 1 }).totalPoints,
  ).toBe(3);
  expect(
    calculateCustomerRisk({ ...profile, latestSuspiciousCaseAtMs: MIDNIGHT_IST + 1 }).totalPoints,
  ).toBe(0);
});
