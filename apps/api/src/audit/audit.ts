import type { Executor } from '../db/database';

export interface AuditEvent {
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}

/**
 * Appends an audit event. Pass the transaction of the action being audited, so that the
 * action and its record are committed together or not at all. Never include passwords,
 * tokens or full account numbers in metadata.
 */
export async function writeAudit(db: Executor, event: AuditEvent): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      actor_id: event.actorId,
      action: event.action,
      resource_type: event.resourceType,
      resource_id: event.resourceId ?? null,
      metadata: JSON.stringify(event.metadata ?? {}),
      request_id: event.requestId ?? null,
    })
    .execute();
}
