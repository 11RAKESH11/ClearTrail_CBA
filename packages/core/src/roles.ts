export const ROLES = ['CUSTOMER', 'TELLER', 'INVESTIGATOR', 'SUPERVISOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Roles an administrator may create. Customers register themselves. */
export const STAFF_ROLES = ['TELLER', 'INVESTIGATOR', 'SUPERVISOR', 'ADMIN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: 'Customer',
  TELLER: 'Teller',
  INVESTIGATOR: 'Investigator',
  SUPERVISOR: 'Supervisor',
  ADMIN: 'Administrator',
};

export const PERMISSIONS = [
  'banking.own',
  'cash.post',
  'customers.search',
  'customers.read',
  'customers.signin.reset',
  'monitoring.read',
  'alerts.assign.self',
  'alerts.assign.any',
  'alerts.dispose',
  'restrictions.request',
  'refunds.request',
  'approvals.decide',
  'rules.read',
  'rules.draft',
  'backtests.run',
  'audit.read',
  'users.manage',
  'system.health',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Role to permission matrix (PRD section 29.1). Access is denied unless listed here.
 * Ownership rules (for example "own alerts only") are enforced separately per resource.
 */
const MATRIX: Record<Role, readonly Permission[]> = {
  CUSTOMER: ['banking.own'],
  TELLER: ['cash.post', 'customers.search', 'customers.signin.reset'],
  INVESTIGATOR: [
    'customers.search',
    'customers.read',
    'monitoring.read',
    'alerts.assign.self',
    'alerts.dispose',
    'restrictions.request',
    'refunds.request',
  ],
  SUPERVISOR: [
    'customers.search',
    'customers.read',
    'monitoring.read',
    'alerts.assign.any',
    'restrictions.request',
    'refunds.request',
    'approvals.decide',
    'rules.read',
    'backtests.run',
    'audit.read',
  ],
  ADMIN: ['rules.read', 'rules.draft', 'backtests.run', 'users.manage', 'system.health'],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return MATRIX[role];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return MATRIX[role].includes(permission);
}
