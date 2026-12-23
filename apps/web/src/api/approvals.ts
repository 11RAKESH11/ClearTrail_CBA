export const APPROVAL_KINDS = {
  ALERT_DISPOSITION: 'Alert disposition',
  ACCOUNT_RESTRICTION: 'Account restriction',
  CASE_CLOSURE: 'Case closure',
  RULE_ACTIVATION: 'Rule activation',
  RISK_OVERRIDE: 'Risk rating override',
  PAYMENT_REFUND: 'Payment refund',
} as const;

export type ApprovalKind = keyof typeof APPROVAL_KINDS;
