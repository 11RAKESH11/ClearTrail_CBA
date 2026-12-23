import type { BankCode, PaymentReportReason } from '@cleartrail/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { accountQueryKey } from './accounts';
import type { AlertAccount } from './alerts';
import { api } from './client';

interface ReportAccount extends AlertAccount {
  /** A request about this account waits for a supervisor. */
  requestPending: boolean;
}

/** What a customer said about a payment they sent, and where the money is now. For staff. */
export interface ReportedPayment {
  id: string;
  /** The alert this report opened or joined. */
  alertId: string;
  reason: PaymentReportReason;
  note: string | null;
  reportedAt: string;
  sender: {
    id: string;
    name: string;
    accountsLocked: number;
    restrictedAccounts: ReportAccount[];
  };
  payment: {
    id: string;
    amountPaise: number;
    postedAt: string;
    /** Where a refund goes back to. */
    fromAccount: string;
    /** The latest request to give the money back. Once approved, it has moved. */
    refund: {
      status: 'PENDING' | 'APPROVED' | 'RETURNED' | 'CANCELLED';
      amountPaise: number;
      decisionReason: string | null;
      decidedAt: string | null;
    } | null;
  };
  receiver: {
    /** As the sender had saved it, which can differ from the name of the holder. */
    payeeName: string | null;
    bankCode: BankCode;
    accountNumber: string;
    /** Empty when the account is at another bank. */
    account:
      | (ReportAccount & {
          closedAt: string | null;
          holder: { id: string; name: string };
          balancePaise: number;
          sentSincePaise: number;
          /** Other reported payments into this account that were not refunded. */
          otherReports: number;
        })
      | null;
  };
}

interface ReportReceipt {
  reason: PaymentReportReason;
  reportedAt: string;
  lockedAccounts: number;
}

/** Lets customers report a payment they sent. */
export function useReportPayment(paymentId: string) {
  const user = useUser();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { reason: PaymentReportReason; note?: string; lockAccounts: boolean }) =>
      api<ReportReceipt>(`/transactions/${paymentId}/report`, { method: 'POST', body }),
    // After a refusal too: another window may have reported the payment already.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['transaction', user.id, paymentId] });
      void client.invalidateQueries({ queryKey: ['account-history', user.id] });
      void client.invalidateQueries({ queryKey: accountQueryKey(user.id) });
    },
  });
}
