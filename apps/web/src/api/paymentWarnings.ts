import type { PaymentWarningAnswer, UnusualPayment } from '@cleartrail/core';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

/** Why a payment is unusual for this customer. Its id goes along if they pay anyway. */
export interface PaymentWarning extends UnusualPayment {
  id: string;
}

/** For staff: a warning that the payer saw before a payment, and what they answered. */
export interface SeenWarning extends UnusualPayment {
  transactionId: string;
  answer: PaymentWarningAnswer;
}

/**
 * Asks whether a payment to somebody else is unusual for this customer. If the check itself
 * fails, they can go on without it.
 */
export function usePaymentCheck(
  { idempotencyKey, body }: { idempotencyKey: string; body: object },
  enabled: boolean,
) {
  const check = useQuery({
    queryKey: ['payment-check', idempotencyKey],
    queryFn: () =>
      api<{ warning: PaymentWarning | null }>('/transfers/checks', { method: 'POST', body }),
    enabled,
    // One answer for one payment: a warning must not appear while the payment is being sent.
    retry: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  return { warning: check.data?.warning ?? null, checking: check.isFetching };
}
