import type { TransferPurpose } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

export type SpendingPurpose = TransferPurpose | 'CASH';

interface Flow {
  inPaise: number;
  outPaise: number;
}

/**
 * What came into and left all accounts of the signed-in customer, without the money moved between
 * them. The months and days are in order, and the last ones are not over yet.
 */
export interface MoneyFlow {
  months: (Flow & { month: string })[];
  days: (Flow & { day: string })[];
  /** Of the last 30 days, the highest amount first. */
  spending: { purpose: SpendingPurpose; amountPaise: number }[];
}

export function useMoneyFlow() {
  const { id } = useUser();
  return useQuery({
    queryKey: ['money-flow', id],
    queryFn: () => api<MoneyFlow>('/accounts/money-flow'),
  });
}
