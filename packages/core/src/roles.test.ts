import { describe, expect, it } from 'vitest';
import { hasPermission, PERMISSIONS, ROLES } from './roles';

describe('permission matrix', () => {
  it('lets only customers use own banking', () => {
    expect(ROLES.filter((r) => hasPermission(r, 'banking.own'))).toEqual(['CUSTOMER']);
  });

  it('keeps administrators away from investigations', () => {
    expect(hasPermission('ADMIN', 'monitoring.read')).toBe(false);
    expect(hasPermission('ADMIN', 'customers.read')).toBe(false);
  });

  it('keeps tellers away from monitoring data', () => {
    expect(hasPermission('TELLER', 'monitoring.read')).toBe(false);
    expect(hasPermission('TELLER', 'customers.read')).toBe(false);
  });

  it('lets only tellers, who see the customer in person, reset a sign-in', () => {
    expect(ROLES.filter((r) => hasPermission(r, 'customers.signin.reset'))).toEqual(['TELLER']);
  });

  it('gives approval decisions only to supervisors', () => {
    expect(ROLES.filter((r) => hasPermission(r, 'approvals.decide'))).toEqual(['SUPERVISOR']);
  });

  it('gives every permission to at least one role', () => {
    for (const p of PERMISSIONS) {
      expect(
        ROLES.some((r) => hasPermission(r, p)),
        p,
      ).toBe(true);
    }
  });
});
