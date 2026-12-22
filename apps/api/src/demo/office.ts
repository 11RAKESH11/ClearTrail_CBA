import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import type { Db } from '../db/database';
import type { Bank } from './bank';
import type { DemoClock } from './clock';
import { STAFF, type PersonKey, type StaffKey } from './people';

type Json = Record<string, unknown>;
type CaseOutcome = 'SUSPICIOUS_SIMULATED' | 'NOT_SUSPICIOUS' | 'INCONCLUSIVE';

/** Staff work, sent through the real API so every permission and approval rule applies. */
export async function openOffice(
  app: Express,
  db: Db,
  clock: DemoClock,
  bank: Bank,
  password: string,
) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const tokens = new Map<StaffKey, { value: string; at: number }>();

  async function send<T>(path: string, body: Json, token?: string): Promise<T> {
    const response = await fetch(root + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as T;
    if (!response.ok) {
      throw new Error(`Demonstration step ${path} failed: ${JSON.stringify(result)}`);
    }
    return result;
  }

  async function act<T = { id: string }>(as: StaffKey, path: string, body: Json = {}): Promise<T> {
    let token = tokens.get(as);
    if (!token || clock.now() - token.at > 10 * 60_000) {
      const { accessToken } = await send<{ accessToken: string }>('/auth/login', {
        email: STAFF[as].email,
        password,
      });
      token = { value: accessToken, at: clock.now() };
      tokens.set(as, token);
    }
    // Separate the entries that appear together on one timeline.
    await clock.set(clock.now() + 40_000);
    return send<T>(path, body, token.value);
  }

  const alertOf = (customer: PersonKey) =>
    db
      .selectFrom('alerts')
      .select(['id', 'version', 'level', 'status'])
      .where('customer_id', '=', bank.customerId(customer))
      .where('status', '!=', 'CLOSED')
      .orderBy('created_at', 'desc')
      .executeTakeFirstOrThrow(() => new Error(`${customer} has no open alert`));
  const caseOf = (id: string) =>
    db.selectFrom('cases').select('version').where('id', '=', id).executeTakeFirstOrThrow();

  async function decide(kind: string, resourceId: string, reason: string) {
    const pending = await db
      .selectFrom('approvals')
      .select(['id', 'version'])
      .where('kind', '=', kind as 'CASE_CLOSURE')
      .where('resource_id', '=', resourceId)
      .where('status', '=', 'PENDING')
      .executeTakeFirstOrThrow();
    await act('supervisor', `/approvals/${pending.id}/decision`, {
      decision: 'APPROVE',
      version: pending.version,
      reason,
    });
  }

  return {
    act,
    decide,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),

    async claim(as: StaffKey, customer: PersonKey) {
      const alert = await alertOf(customer);
      await act(as, `/alerts/${alert.id}/assign`, {
        assigneeId: bank.userId(as),
        version: alert.version,
      });
      return alert.id;
    },

    async dispose(
      as: StaffKey,
      customer: PersonKey,
      disposition: 'FALSE_POSITIVE' | 'INCONCLUSIVE',
      rationale: string,
    ) {
      const alert = await alertOf(customer);
      await act(as, `/alerts/${alert.id}/disposition`, {
        disposition,
        rationale,
        version: alert.version,
      });
      return alert.id;
    },

    async openCase(as: StaffKey, customer: PersonKey, summary: string) {
      const alert = await alertOf(customer);
      const { id } = await act(as, '/cases', { alertIds: [alert.id], summary });
      return id;
    },
    note: (as: StaffKey, caseId: string, body: string) =>
      act(as, `/cases/${caseId}/notes`, { body }),
    pin: (as: StaffKey, caseId: string, evidence: Json) =>
      act(as, `/cases/${caseId}/evidence`, evidence),

    async proposeClosure(as: StaffKey, caseId: string, outcome: CaseOutcome, rationale: string) {
      const { version } = await caseOf(caseId);
      await act(as, `/cases/${caseId}/closure`, { outcome, rationale, version });
    },

    restrict: (
      as: StaffKey,
      customer: PersonKey,
      target: 'DEBIT' | 'FULL',
      reason: string,
      caseId: string,
    ) =>
      act(as, `/accounts/${bank.accountId(customer)}/restriction-requests`, {
        target,
        reason,
        caseId,
      }),

    async checkAudit() {
      const result = await act<{ valid: boolean }>('supervisor', '/audit/verify');
      if (!result.valid) throw new Error('The demonstration audit chain is not valid.');
    },
  };
}
export type Office = Awaited<ReturnType<typeof openOffice>>;
