import { describe, expect, it } from 'vitest';
import { amountSteps, duration, rupeesInWords } from './figures';

const LAKH = 10_000_000;

describe('amounts', () => {
  it.each([
    [0, '₹0'],
    [123_450, '₹1,235'],
    [LAKH, '₹1 lakh'],
    [435_766_600, '₹43.6 lakh'],
    [99.94 * LAKH, '₹99.9 lakh'],
    [99.95 * LAKH, '₹1 crore'],
    [1_038_638_800, '₹1.04 crore'],
  ])('says %i paise as %s', (paise, words) => expect(rupeesInWords(paise)).toBe(words));

  it.each([
    ['the highest bar', 15.9 * LAKH, [0, 5, 10, 15, 20].map((lakhs) => lakhs * LAKH)],
    ['a bar that fits exactly', 4 * LAKH, [0, 1, 2, 3, 4].map((lakhs) => lakhs * LAKH)],
    ['no money at all', 0, [0, 10_000, 20_000, 30_000, 40_000]],
  ])('finds round steps for %s', (_what, highest, steps) =>
    expect(amountSteps(highest)).toEqual(steps),
  );
});

describe('lengths of time', () => {
  it.each([
    [null, 'Not available'],
    [0.4, 'Under 1 second'],
    [1, '1 second'],
    [90, '2 minutes'],
    [5_400, '1.5 hours'],
    [86_400, '1 day'],
    [127_872, '1.5 days'],
  ])('says %s seconds as %s', (seconds, words) => expect(duration(seconds)).toBe(words));
});
