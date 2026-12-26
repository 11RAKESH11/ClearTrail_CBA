const LAKH = 100_000;
const CRORE = 10_000_000;
const LOWEST_TOP_PAISE = 40_000;

export const NOT_AVAILABLE = 'Not available';

const upTo = (maximumFractionDigits: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits });
export const number = upTo(0);
const oneDecimal = upTo(1);
const twoDecimals = upTo(2);
const percentage = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });
const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export const counted = (many: number, one: string, more = `${one}s`) =>
  `${number.format(many)} ${many === 1 ? one : more}`;

export const percent = (share: number | null) =>
  share === null ? NOT_AVAILABLE : percentage.format(share);

const UNITS = [
  { unit: 'day', seconds: 86_400, format: oneDecimal },
  { unit: 'hour', seconds: 3_600, format: oneDecimal },
  { unit: 'minute', seconds: 60, format: number },
  { unit: 'second', seconds: 1, format: number },
];

/** A length of time in its largest unit: 1.5 days, 20 minutes. */
export function duration(seconds: number | null) {
  if (seconds === null) return NOT_AVAILABLE;
  const size = UNITS.find((item) => seconds >= item.seconds);
  if (!size) return 'Under 1 second';
  const amount = size.format.format(seconds / size.seconds);
  return `${amount} ${size.unit}${amount === '1' ? '' : 's'}`;
}

/** How long a period is, for after "previous": 30 days, year. */
export function lengthOfPeriod(days: number) {
  if (days === 1) return 'day';
  return days >= 365 ? 'year' : `${days} days`;
}

export const wholeRupees = (paise: number) => rupees.format(Math.round(paise / 100));

/** Large amounts the way people say them: ₹43.6 lakh, ₹1.04 crore. */
export function rupeesInWords(paise: number) {
  const amount = paise / 100;
  // From here on the lakhs would round up to 100.
  if (amount >= 99.95 * LAKH) return `₹${twoDecimals.format(amount / CRORE)} crore`;
  return amount >= LAKH ? `₹${oneDecimal.format(amount / LAKH)} lakh` : wholeRupees(paise);
}

/** Round amounts from zero to just above the highest bar, at most four steps apart. */
export function amountSteps(highest: number) {
  const top = Math.max(highest, LOWEST_TOP_PAISE);
  const unit = 10 ** Math.floor(Math.log10(top / 4));
  const step = unit * ([1, 2, 2.5, 5].find((size) => size * unit >= top / 4) ?? 10);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, index) => index * step);
}

/** The dark label that tells the exact figures of the place under the pointer. */
export const darkLabel = {
  px: 1.5,
  py: 1,
  border: 0,
  borderRadius: '10px',
  fontSize: '0.8125rem',
  lineHeight: 1.45,
  color: '#fff',
  bgcolor: '#17112e',
  boxShadow: '0 10px 24px rgba(23,17,46,0.22)',
} as const;
