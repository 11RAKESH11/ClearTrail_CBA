const DAY_MS = 86_400_000;

/** A payment that a customer sent to somebody else. */
export interface SentPayment {
  atMs: number;
  amountPaise: number;
  /** The account that was paid. Payments to the same account share this value. */
  payee: string;
  /** The customer told the bank that this payment was fraud. */
  reported?: boolean;
}

export interface PaymentWarningSettings {
  /** Payments below this share of a month's income are never questioned. */
  incomeShare: number;
  /** The limit is never lower or higher than these amounts, whatever the income. */
  lowestLimitPaise: number;
  highestLimitPaise: number;
  /** What a payee got in these days is added together, and does not count as usual yet. */
  recentDays: number;
  /** For a payee the customer knows, that sum must be this many times the most they got before. */
  knownPayeeTimes: number;
}

export const PAYMENT_WARNING_SETTINGS: PaymentWarningSettings = {
  // About a week's pay, so that people with a small income are protected as well.
  incomeShare: 0.25,
  lowestLimitPaise: 2_000_00,
  // In April 2026 the Reserve Bank of India proposed to hold payments from this amount.
  highestLimitPaise: 10_000_00,
  recentDays: 7,
  knownPayeeTimes: 10,
};
/** How far back to look for the largest payment, which the customer is shown for comparison. */
export const LARGEST_PAYMENT_DAYS = 90;

export const PAYMENT_WARNING_REASONS = ['REPORTED_PAYEE', 'NEW_PAYEE', 'MUCH_MORE'] as const;
export type PaymentWarningReason = (typeof PAYMENT_WARNING_REASONS)[number];

/** Why a payment is unusual for this customer. All of it comes from their own payments. */
export interface UnusualPayment {
  reason: PaymentWarningReason;
  /** What this payee already got in the last 7 days. */
  recentPaise: number;
  /** The most this payee got in one payment before those days. Empty for a new payee. */
  usualPaise: number | null;
  /** The most the customer sent to anybody in one payment in the last 90 days, if anything. */
  largestPaise: number | null;
}

/**
 * What a customer can say about a payment after a warning. Each answer but the last one describes
 * how a common kind of scam begins.
 */
export const PAYMENT_WARNING_ANSWERS = [
  'DANGER',
  'PROFIT',
  'SELLER',
  'NEW_NUMBER',
  'NONE',
] as const;
export type PaymentWarningAnswer = (typeof PAYMENT_WARNING_ANSWERS)[number];

export const PAYMENT_WARNING_STATEMENTS: Record<PaymentWarningAnswer, string> = {
  DANGER: 'Somebody told me that my money is in danger, or that I must pay a fine',
  PROFIT: 'I was promised a profit, a job, a loan or a prize',
  SELLER: 'I am buying something from a person I have not met',
  NEW_NUMBER: 'Somebody I know wrote from a new number, or sent new bank details',
  NONE: 'None of these',
};

/**
 * Finds out whether a payment is unusual for the customer who is about to send it: a large amount
 * for a new payee, far more than a payee they know ever got, or money for a payee they reported.
 *
 * Payments of the last few days are added to this one, so splitting a large amount does not hide
 * it, and the first payment of a scam does not make the next one look normal.
 */
export function findUnusualPayment(
  payment: SentPayment,
  customer: { monthlyIncomePaise: number; earlier: readonly SentPayment[] },
  settings: PaymentWarningSettings = PAYMENT_WARNING_SETTINGS,
): UnusualPayment | null {
  const recentSince = payment.atMs - settings.recentDays * DAY_MS;
  const largestSince = payment.atMs - LARGEST_PAYMENT_DAYS * DAY_MS;
  let reported = false;
  let recentPaise = 0;
  let usualPaise: number | null = null;
  let largestPaise: number | null = null;
  for (const sent of customer.earlier) {
    if (sent.payee === payment.payee) {
      reported ||= sent.reported ?? false;
      if (sent.atMs > recentSince) recentPaise += sent.amountPaise;
      else usualPaise = Math.max(usualPaise ?? 0, sent.amountPaise);
    }
    if (sent.atMs > largestSince && !sent.reported) {
      largestPaise = Math.max(largestPaise ?? 0, sent.amountPaise);
    }
  }

  const facts = { recentPaise, usualPaise, largestPaise };
  if (reported) return { reason: 'REPORTED_PAYEE', ...facts };
  const limitPaise = Math.min(
    Math.max(customer.monthlyIncomePaise * settings.incomeShare, settings.lowestLimitPaise),
    settings.highestLimitPaise,
  );
  const totalPaise = recentPaise + payment.amountPaise;
  if (totalPaise < limitPaise) return null;
  if (usualPaise === null) return { reason: 'NEW_PAYEE', ...facts };
  return totalPaise >= usualPaise * settings.knownPayeeTimes
    ? { reason: 'MUCH_MORE', ...facts }
    : null;
}
