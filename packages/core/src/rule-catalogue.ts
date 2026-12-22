export const RULE_CODES = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09'] as const;
export type RuleCode = (typeof RULE_CODES)[number];

export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export type AlertPolicy = 'ALWAYS' | 'BY_SCORE';

interface ParameterSpec {
  default: number;
  min: number;
  max: number;
  fractional?: true;
}

const specs = {
  R01: { amountThresholdPaise: { default: 100_000_000, min: 1, max: Number.MAX_SAFE_INTEGER } },
  R02: {
    countThreshold: { default: 5, min: 1, max: Number.MAX_SAFE_INTEGER },
    windowMinutes: { default: 10, min: 1, max: 1_440 },
  },
  R03: {
    minAmountPaise: { default: 90_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
    maxAmountPaise: { default: 100_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
    minCount: { default: 3, min: 1, max: Number.MAX_SAFE_INTEGER },
    windowDays: { default: 7, min: 1, max: 365 },
  },
  R04: {
    minCreditPaise: { default: 20_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
    minOutflowPercent: { default: 80, min: 1, max: 100 },
    windowHours: { default: 24, min: 1, max: 8_760 },
  },
  R05: {
    idleDays: { default: 180, min: 1, max: 3_650 },
    minAmountPaise: { default: 10_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  R06: {
    minimumActiveDays: { default: 20, min: 1, max: 365 },
    windowDays: { default: 90, min: 1, max: 365 },
    minDeviation: { default: 5, min: 0.01, max: 1_000, fractional: true },
    minOutflowPaise: { default: 5_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  R07: {
    windowDays: { default: 30, min: 1, max: 365 },
    turnoverMultiplier: { default: 3, min: 1, max: 1_000 },
    minCreditsPaise: { default: 10_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  R08: {
    windowHours: { default: 12, min: 1, max: 8_760 },
    minCounterparties: { default: 10, min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  R09: {
    windowDays: { default: 7, min: 1, max: 365 },
    minHops: { default: 3, min: 3, max: 5 },
    maxHops: { default: 5, min: 3, max: 5 },
    minHopAmountPaise: { default: 5_000_000, min: 1, max: Number.MAX_SAFE_INTEGER },
    minRetentionPercent: { default: 80, min: 1, max: 100 },
    maxRetentionPercent: { default: 100, min: 1, max: 100 },
  },
} satisfies Record<RuleCode, Record<string, ParameterSpec>>;

export type RuleParameters<C extends RuleCode> = {
  [Field in keyof (typeof specs)[C]]: number;
};

export interface RuleVersion {
  code: RuleCode;
  versionId: string;
  version: number;
  params: unknown;
  points: number;
  floor: RiskLevel | null;
  policy: AlertPolicy;
  enabled: boolean;
}

export function validateRuleParameters<C extends RuleCode>(
  code: C,
  params: unknown,
): RuleParameters<C> {
  const expected: Record<string, ParameterSpec> = specs[code];
  if (
    !params ||
    typeof params !== 'object' ||
    Array.isArray(params) ||
    Object.keys(params).length !== Object.keys(expected).length
  ) {
    throw new RangeError(`${code} requires exactly the defined parameters.`);
  }

  const validated: Record<string, number> = {};
  for (const [key, spec] of Object.entries(expected)) {
    const value = (params as Record<string, unknown>)[key];
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (!spec.fractional && !Number.isSafeInteger(value)) ||
      value < spec.min ||
      value > spec.max
    ) {
      throw new RangeError(`${code} parameter ${key} is outside its allowed range.`);
    }
    validated[key] = value;
  }
  if (code === 'R03' && (validated.minAmountPaise ?? 0) > (validated.maxAmountPaise ?? 0)) {
    throw new RangeError('R03 minimum amount must be at or below the maximum.');
  }
  if (code === 'R06' && (validated.minimumActiveDays ?? 0) > (validated.windowDays ?? 0)) {
    throw new RangeError('R06 minimum active days must fit in the history window.');
  }
  if (
    code === 'R09' &&
    ((validated.minHops ?? 0) > (validated.maxHops ?? 0) ||
      (validated.minRetentionPercent ?? 0) > (validated.maxRetentionPercent ?? 0))
  ) {
    throw new RangeError('R09 minimum hops and retention must be at or below their maximums.');
  }
  return validated as RuleParameters<C>;
}

interface RuleMetadata {
  name: string;
  description: string;
  checklist: string[];
  points: number;
  floor: RiskLevel | null;
  policy: AlertPolicy;
}

const metadata: Record<RuleCode, RuleMetadata> = {
  R01: {
    name: 'High value',
    description: 'A single customer-initiated movement above the configured amount.',
    checklist: [
      'Check the stated payment purpose.',
      'Compare the amount with the customer profile.',
    ],
    points: 40,
    floor: 'HIGH',
    policy: 'ALWAYS',
  },
  R02: {
    name: 'High frequency',
    description: 'More customer-initiated transactions than expected within a short window.',
    checklist: [
      'Review the transactions in the burst.',
      'Check for a regular business activity pattern.',
    ],
    points: 25,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R03: {
    name: 'Structuring',
    description: 'Repeated customer-initiated amounts in the same direction and value band.',
    checklist: [
      'Review the amounts and timing together.',
      'Check whether the movements share a purpose or counterparty.',
    ],
    points: 50,
    floor: 'HIGH',
    policy: 'ALWAYS',
  },
  R04: {
    name: 'Pass-through',
    description: 'Outflows quickly follow a large credit other than payroll.',
    checklist: ['Identify the qualifying credit.', 'Review the source and destination of funds.'],
    points: 35,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R05: {
    name: 'Dormant reactivation',
    description: 'A substantial customer-initiated movement follows a long idle period.',
    checklist: [
      'Confirm the date of the previous activity.',
      'Check whether the pattern is seasonal.',
    ],
    points: 30,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R06: {
    name: 'Baseline deviation',
    description:
      'Outflow on the current business day differs substantially from the customer baseline.',
    checklist: [
      'Review the baseline and its active-day count.',
      'Check for a one-time explanation for the outflow.',
    ],
    points: 25,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R07: {
    name: 'Profile mismatch',
    description: 'Recent credits substantially exceed the customer’s declared monthly turnover.',
    checklist: [
      'Check when the declaration was made.',
      'Review the credits that contributed to the total.',
    ],
    points: 20,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R08: {
    name: 'Fan-in or fan-out',
    description:
      'Transfers link one customer to many distinct counterparties in the same direction.',
    checklist: [
      'Check whether the pattern is consistent with the customer’s activity.',
      'Review the distinct counterparties and related transfers.',
    ],
    points: 30,
    floor: 'MEDIUM',
    policy: 'ALWAYS',
  },
  R09: {
    name: 'Circular flow',
    description: 'A time-ordered sequence of in-bank transfers returns funds to the first account.',
    checklist: [
      'Review the underlying transfers in order.',
      'Compare the amounts retained at each hop and check stated purposes.',
    ],
    points: 50,
    floor: 'HIGH',
    policy: 'ALWAYS',
  },
};

export const RULE_CATALOGUE = RULE_CODES.map((code) => ({
  code,
  ...metadata[code],
  params: Object.fromEntries(Object.entries(specs[code]).map(([key, spec]) => [key, spec.default])),
  enabled: true,
}));
