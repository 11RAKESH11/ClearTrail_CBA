import type { Role } from '@cleartrail/core';

export type PageKey =
  | 'home'
  | 'profile'
  | 'staffUsers'
  | 'accounts'
  | 'alerts'
  | 'approvals'
  | 'myWork'
  | 'audit'
  | 'history'
  | 'beneficiaries'
  | 'transfer'
  | 'customers'
  | 'cash'
  | 'dashboard'
  | 'cases'
  | 'network'
  | 'rings'
  | 'system'
  | 'rules'
  | 'ruleLab'
  | 'modelResults';

export interface NavItem {
  path: string;
  label: string;
  page: PageKey;
}

const overview: NavItem = { path: '/', label: 'Overview', page: 'home' };

/** Navigation per role (PRD section 26.1). A path not listed for a role is not available to it. */
export const NAVIGATION: Record<Role, NavItem[]> = {
  CUSTOMER: [
    overview,
    { path: '/accounts', label: 'Accounts', page: 'accounts' },
    { path: '/transfer', label: 'Transfer', page: 'transfer' },
    { path: '/beneficiaries', label: 'Beneficiaries', page: 'beneficiaries' },
    { path: '/history', label: 'History and statements', page: 'history' },
    { path: '/profile', label: 'Profile', page: 'profile' },
  ],
  TELLER: [
    overview,
    { path: '/customers', label: 'Customer lookup', page: 'customers' },
    { path: '/cash', label: 'Cash transaction', page: 'cash' },
  ],
  INVESTIGATOR: [
    overview,
    { path: '/my-work', label: 'My work', page: 'myWork' },
    { path: '/alerts', label: 'Alert queue', page: 'alerts' },
    { path: '/cases', label: 'Cases', page: 'cases' },
    { path: '/customers', label: 'Customers', page: 'customers' },
    { path: '/network', label: 'Network', page: 'network' },
    { path: '/rings', label: 'Fraud rings', page: 'rings' },
    { path: '/dashboard', label: 'Dashboard', page: 'dashboard' },
    { path: '/model-results', label: 'Model results', page: 'modelResults' },
  ],
  SUPERVISOR: [
    overview,
    { path: '/approvals', label: 'Approvals', page: 'approvals' },
    { path: '/alerts', label: 'Alert queue', page: 'alerts' },
    { path: '/cases', label: 'Cases', page: 'cases' },
    { path: '/network', label: 'Network', page: 'network' },
    { path: '/rings', label: 'Fraud rings', page: 'rings' },
    { path: '/customers', label: 'Customers', page: 'customers' },
    { path: '/rules', label: 'Rules', page: 'rules' },
    { path: '/rule-lab', label: 'Rule lab', page: 'ruleLab' },
    { path: '/model-results', label: 'Model results', page: 'modelResults' },
    { path: '/dashboard', label: 'Dashboard', page: 'dashboard' },
    { path: '/audit', label: 'Audit', page: 'audit' },
  ],
  ADMIN: [
    overview,
    { path: '/rules', label: 'Rules', page: 'rules' },
    { path: '/rule-lab', label: 'Rule lab', page: 'ruleLab' },
    { path: '/model-results', label: 'Model results', page: 'modelResults' },
    { path: '/dashboard', label: 'Rule productivity', page: 'dashboard' },
    { path: '/admin/users', label: 'Staff users', page: 'staffUsers' },
    { path: '/system', label: 'System health', page: 'system' },
  ],
};

export function navItemFor(role: Role, path: string): NavItem | undefined {
  const normalised = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return NAVIGATION[role].find((item) => item.path === normalised);
}
