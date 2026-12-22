/**
 * Money is always held as a whole number of paise (1 rupee = 100 paise).
 * Floating-point rupee values are never stored or summed.
 */
export type Paise = number;

export function assertPaise(value: number): asserts value is Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('Amount must be a whole number of paise');
  }
}

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats paise with Indian digit grouping, for example 95000000 -> "₹9,50,000.00". */
export function formatPaise(value: Paise): string {
  assertPaise(value);
  return inr.format(value / 100);
}

/** Parses a rupee string such as "9,50,000.50" into paise without floating-point arithmetic. */
export function rupeesToPaise(input: string): Paise {
  const text = input.trim().replace(/,/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) {
    throw new RangeError(`Not a valid rupee amount: "${input}"`);
  }
  const rupees = match[1] ?? '0';
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const paise = Number(rupees) * 100 + Number(fraction);
  assertPaise(paise);
  return paise;
}
