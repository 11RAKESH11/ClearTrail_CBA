export const BANK_CODES = ['DEMO', 'HARBOR'] as const;
export type BankCode = (typeof BANK_CODES)[number];

export const INTERNAL_BANK_CODE = 'DEMO';

export const BANKS: Record<BankCode, string> = {
  DEMO: 'Demo Bank',
  HARBOR: 'Harbor Bank',
};

export function maskAccountNumber(number: string): string {
  return `•••• ${number.slice(-4)}`;
}

export interface Beneficiary {
  id: string;
  name: string;
  accountNumber: string;
  bankCode: BankCode;
}
