import { formatPaise } from '@cleartrail/core';

const parameterLabels: Record<string, string> = {
  amountThresholdPaise: 'Amount threshold',
  countThreshold: 'Count threshold',
  windowMinutes: 'Window (minutes)',
  minAmountPaise: 'Minimum amount',
  maxAmountPaise: 'Maximum amount',
  minCount: 'Minimum count',
  windowDays: 'Window (days)',
  minCreditPaise: 'Minimum credit',
  minOutflowPercent: 'Minimum outflow (%)',
  windowHours: 'Window (hours)',
  idleDays: 'Idle days',
  minimumActiveDays: 'Minimum active days',
  minDeviation: 'Minimum deviation',
  minOutflowPaise: 'Minimum outflow',
  turnoverMultiplier: 'Turnover multiplier',
  minCreditsPaise: 'Minimum credits',
};
const numberFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 5 });

/** Rule amounts are stored in paise and shown in rupees. */
export const isAmountParameter = (key: string) => key.endsWith('Paise');

export const parameterLabel = (key: string) => parameterLabels[key] ?? key;

export function parameterValue(key: string, value: number) {
  return isAmountParameter(key) && Number.isSafeInteger(value)
    ? formatPaise(value)
    : numberFormat.format(value);
}
