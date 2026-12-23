/**
 * Results of the two model tests and the ring finder test, copied from docs/ml-model-results.json,
 * docs/ml-model-confirmation.json and docs/ring-finder-results.json. A test checks that these
 * figures match those files.
 */
export type Method = 'rules' | 'zScore' | 'isolationForest' | 'gradientBoosting';

export const METHOD_NAMES: Record<Method, string> = {
  rules: 'Nine rules, by rule score',
  zScore: 'Simple statistics (z-score)',
  isolationForest: 'Isolation Forest',
  gradientBoosting: 'Gradient boosting',
};

export interface ModelTest {
  candidate: Method;
  passed: boolean;
  banks: number;
  suspicious: number;
  /** Share of the top 20 places that held a suspicious customer. */
  precision: Record<Method, number>;
  /** Share found when the pattern was left out of training. Rules are not trained. */
  unseen: Record<Exclude<Method, 'rules'>, number>;
}

export const FIRST_TEST: ModelTest = {
  candidate: 'gradientBoosting',
  passed: false,
  banks: 6,
  suspicious: 85,
  precision: { rules: 0.3585, zScore: 0.4333, isolationForest: 0.5083, gradientBoosting: 0.575 },
  unseen: { zScore: 0.7903, isolationForest: 0.8525, gradientBoosting: 0.63 },
};

export const CONFIRMATION: ModelTest = {
  candidate: 'isolationForest',
  passed: true,
  banks: 10,
  suspicious: 209,
  precision: { rules: 0.4934, zScore: 0.56, isolationForest: 0.64, gradientBoosting: 0.725 },
  unseen: { zScore: 0.7037, isolationForest: 0.8088, gradientBoosting: 0.6245 },
};

/** Confirmation test: share of customers Isolation Forest found, by pattern left out of training. */
export const PATTERNS_FOUND: readonly [pattern: string, customers: number, found: number][] = [
  ['Burst', 23, 1],
  ['Pass-through', 16, 1],
  ['Spending spike', 13, 1],
  ['Structuring', 23, 0.9565],
  ['Dormant reactivation', 21, 0.9524],
  ['Fan-out', 17, 0.9412],
  ['High value', 26, 0.8077],
  ['Circular flow', 22, 0.6364],
  ['Fan-in', 27, 0.5556],
  ['Profile mismatch', 21, 0.2381],
];

export const RING_TEST = {
  passed: true,
  banks: 12,
  rings: 192,
  /** Groups opened, and how many of those were no ring at all. */
  methods: {
    finder: { found: 166, opened: 218, wrong: 51 },
    largeTransfers: { found: 131, opened: 237, wrong: 106 },
    joinedAlerts: { found: 114, opened: 183, wrong: 68 },
  },
};

export const RING_METHOD_NAMES: Record<keyof typeof RING_TEST.methods, string> = {
  finder: 'Fraud ring finder',
  largeTransfers: 'Linking large transfers',
  joinedAlerts: 'Linking customers with alerts',
};
