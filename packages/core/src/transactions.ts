export const MAX_TRANSACTION_PAISE = 500_000_000;
export const TRANSFER_PURPOSES = ['FAMILY', 'BILLS', 'SAVINGS', 'OTHER'] as const;
export type TransferPurpose = (typeof TRANSFER_PURPOSES)[number];
export const TRANSACTION_TYPES = [
  'TRANSFER',
  'PAYMENT',
  'DEPOSIT',
  'WITHDRAWAL',
  /** The bank returns a reported payment, after two members of staff agreed. */
  'REFUND',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_REPORT_REASONS = ['NOT_ME', 'TRICKED'] as const;
export type PaymentReportReason = (typeof PAYMENT_REPORT_REASONS)[number];

/** What a customer can say is wrong with a payment they sent. */
export const PAYMENT_REPORT_STATEMENTS: Record<PaymentReportReason, string> = {
  NOT_ME: 'I did not make this payment',
  TRICKED: 'I was tricked into making this payment',
};

/** Why an alert was raised when a customer reported a payment. It stands beside the rules' names. */
export const PAYMENT_REPORTED = 'Payment reported as fraud';

export interface TransactionReceipt {
  transactionId: string;
  status: 'POSTED';
  amountPaise: number;
  postedAt: string;
  balanceAfterPaise: number;
}
