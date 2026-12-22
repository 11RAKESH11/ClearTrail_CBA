import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api, apiBlob, saveDownload } from './client';

export type AccountType = 'SAVINGS' | 'CURRENT';

export interface Account {
  id: string;
  number: string;
  type: AccountType;
  balancePaise: number;
  restriction: 'NONE' | 'DEBIT' | 'FULL';
  closedAt: string | null;
}

export interface AccountList {
  accounts: Account[];
}

export const accountQueryKey = (userId: string) => ['accounts', userId];

export async function downloadAccountStatement(accountId: string, from: string, to: string) {
  const dates = new URLSearchParams({ from, to });
  const blob = await apiBlob(`/accounts/${accountId}/statement?${dates}`);
  saveDownload(blob, `statement-${from}-to-${to}.csv`);
}

export function useAccounts() {
  const user = useUser();
  return useQuery({
    queryKey: accountQueryKey(user.id),
    queryFn: () => api<AccountList>('/accounts'),
  });
}

export function accountTypeLabel(type: AccountType) {
  return type === 'SAVINGS' ? 'Savings' : 'Current';
}

export function accountStatus(account: Account) {
  if (account.closedAt) return 'Closed';
  return account.restriction === 'NONE' ? 'Open' : 'Restricted. Contact the bank.';
}
