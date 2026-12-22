export const MAX_TRANSACTION_PAISE = 500_000_000;
export const TRANSFER_PURPOSES = ['FAMILY', 'BILLS', 'SAVINGS', 'OTHER'] as const;
export type TransferPurpose = (typeof TRANSFER_PURPOSES)[number];
export const TRANSACTION_TYPES = ['TRANSFER', 'PAYMENT', 'DEPOSIT', 'WITHDRAWAL'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export interface TransactionReceipt {
  transactionId: string;
  status: 'POSTED';
  amountPaise: number;
  postedAt: string;
  balanceAfterPaise: number;
}
