export const CASE_STATUSES = {
  INVESTIGATING: 'Investigating',
  PENDING_APPROVAL: 'Pending approval',
  CLOSED: 'Closed',
} as const;

export type CaseStatus = keyof typeof CASE_STATUSES;
