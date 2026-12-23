import type { BankCode, Beneficiary, NameCheck } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api, ApiError } from './client';

const path = '/beneficiaries/name-checks';

/** Compares a typed name with the account. If the check itself fails, the customer can go on. */
export async function checkPayeeName(payee: {
  name: string;
  bankCode: BankCode;
  accountNumber: string;
}): Promise<NameCheck> {
  try {
    const { result } = await api<{ result: NameCheck }>(path, { method: 'POST', body: payee });
    return result;
  } catch (error) {
    // Wrong entries and too many attempts are shown in the form.
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) throw error;
    return 'NOT_CHECKED';
  }
}

/** Results by payee. The key starts like the payee list's, so both refresh together. */
export function usePayeeNameChecks(enabled = true) {
  const user = useUser();
  return useQuery({
    queryKey: ['beneficiaries', user.id, 'name-checks'],
    queryFn: async () => {
      const { nameChecks } = await api<{
        nameChecks: { beneficiaryId: string; result: NameCheck }[];
      }>(path);
      return Object.fromEntries(
        nameChecks.map(({ beneficiaryId, result }) => [beneficiaryId, result]),
      ) as Partial<Record<string, NameCheck>>;
    },
    enabled,
  });
}

/** The result for one saved payee, to show before a payment. Own accounts have no payee. */
export function usePayeeNameCheck(payee: Beneficiary | null) {
  const checks = usePayeeNameChecks(payee !== null);
  const result = payee ? checks.data?.[payee.id] : undefined;
  return { result: result ?? 'NOT_CHECKED', checking: !result && checks.isFetching };
}
