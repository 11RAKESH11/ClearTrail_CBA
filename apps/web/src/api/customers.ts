import type { CustomerRiskRating, OccupationCode } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

export interface CustomerSummary {
  id: string;
  fullName: string;
  accountNumbers: string[];
  risk?: CustomerRiskRating | null;
}

export interface CustomerAccount {
  id: string;
  number: string;
  type: 'SAVINGS' | 'CURRENT';
  balancePaise: number;
  restriction: 'NONE' | 'DEBIT' | 'FULL';
  closedAt: string | null;
}

export interface CustomerDetail {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  occupationCode?: OccupationCode;
  declaredMonthlyTurnoverPaise?: number;
  kycStatus?: 'DECLARED';
  accounts: CustomerAccount[];
}

export function loadCustomer(customerId: string): Promise<CustomerDetail> {
  return api(`/customers/${encodeURIComponent(customerId)}`);
}

export function useCustomerDetail(customerId: string | null) {
  const user = useUser();
  return useQuery({
    queryKey: ['customer-detail', user.id, customerId],
    enabled: Boolean(customerId),
    queryFn: () => loadCustomer(customerId!),
  });
}
