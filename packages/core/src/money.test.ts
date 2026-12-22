import { describe, expect, it } from 'vitest';
import { formatPaise, rupeesToPaise } from './money';

describe('formatPaise', () => {
  it('uses Indian digit grouping', () => {
    expect(formatPaise(95_000_000)).toBe('₹9,50,000.00');
    expect(formatPaise(100_000_001)).toBe('₹10,00,000.01');
  });

  it('rejects fractional paise', () => {
    expect(() => formatPaise(1.5)).toThrow(RangeError);
  });
});

describe('rupeesToPaise', () => {
  it.each([
    ['9,50,000', 95_000_000],
    ['10,00,000.01', 100_000_001],
    ['0.5', 50],
    [' 12 ', 1_200],
  ])('parses %s', (input, expected) => {
    expect(rupeesToPaise(input)).toBe(expected);
  });

  it.each(['', '-5', '1.234', 'abc', '1e5'])('rejects %j', (input) => {
    expect(() => rupeesToPaise(input)).toThrow(RangeError);
  });
});
