const DAY_MS = 86_400_000;

/** A payment that a customer sent to somebody else. */
export interface SentPayment {
  atMs: number;
  amountPaise: number;
  /** The account that was paid. Payments to the same account share this value. */
  payee: string;
}

export interface PaymentWarningSettings {
  /** Smaller payments are never questioned. */
  leastPaise: number;
  /** How far back to look for the most this customer usually sends. */
  usualDays: number;
  /** For how long a payee counts as new. Their payments in this time are added together. */
  newPayeeDays: number;
  /** How many times the most ever sent to a payee the customer already knows. */
  knownPayeeTimes: number;
}

export const PAYMENT_WARNING_SETTINGS: PaymentWarningSettings = {
  leastPaise: 10_000_00,
  usualDays: 90,
  newPayeeDays: 7,
  knownPayeeTimes: 5,
};

/** Why a payment is unusual for this customer. All of it comes from their own payments. */
export interface UnusualPayment {
  /** The first payment to this payee. Empty if there was none. */
  firstPaidAtMs: number | null;
  /** The most sent to this payee before in one payment. Empty for a new payee. */
  mostToPayeePaise: number | null;
  /** This payment, and all earlier ones to a new payee. */
  totalPaise: number;
  /** The most sent to anybody in one payment lately, new payees left out. Empty if none. */
  usualMostPaise: number | null;
}

/**
 * Finds out whether a payment is unusual for the customer who is about to send it: more than they
 * have sent to anybody lately, and either to a new payee or far more than that payee ever got.
 *
 * Payments to a new payee count together, so splitting a large amount does not hide it. They do
 * not count as usual yet, so the first payment of a scam does not make the next one look normal.
 */
export function findUnusualPayment(
  payment: SentPayment,
  earlier: readonly SentPayment[],
  settings: PaymentWarningSettings = PAYMENT_WARNING_SETTINGS,
): UnusualPayment | null {
  const firstPaid = new Map<string, number>();
  for (const { payee, atMs } of earlier) {
    firstPaid.set(payee, Math.min(atMs, firstPaid.get(payee) ?? Infinity));
  }
  const newSince = payment.atMs - settings.newPayeeDays * DAY_MS;
  const isNew = (payee: string) => (firstPaid.get(payee) ?? Infinity) > newSince;

  const toPayee = earlier.filter(({ payee }) => payee === payment.payee);
  const newPayee = isNew(payment.payee);
  const totalPaise = newPayee
    ? toPayee.reduce((sum, { amountPaise }) => sum + amountPaise, payment.amountPaise)
    : payment.amountPaise;
  if (totalPaise < settings.leastPaise) return null;

  const usualSince = payment.atMs - settings.usualDays * DAY_MS;
  const usualMost = most(earlier.filter(({ atMs, payee }) => atMs >= usualSince && !isNew(payee)));
  if (usualMost !== null && totalPaise <= usualMost) return null;

  const mostToPayee = newPayee ? null : most(toPayee);
  if (mostToPayee !== null && totalPaise < mostToPayee * settings.knownPayeeTimes) return null;
  return {
    firstPaidAtMs: firstPaid.get(payment.payee) ?? null,
    mostToPayeePaise: mostToPayee,
    totalPaise,
    usualMostPaise: usualMost,
  };
}

function most(payments: readonly SentPayment[]): number | null {
  return payments.length ? Math.max(...payments.map(({ amountPaise }) => amountPaise)) : null;
}
