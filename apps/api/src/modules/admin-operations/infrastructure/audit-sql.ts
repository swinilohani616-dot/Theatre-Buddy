import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import type { Actor } from '../../audit/audit.service.js';

export interface AuditRecord {
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Writes an audit record (docs/03 §8) on a raw pg client, for changes made inside reservation
 * transactions (`AuditService` needs a Drizzle transaction). Same columns and meaning: the
 * record commits or rolls back with the change. `actor` null means the worker (SYSTEM).
 */
export async function recordAudit(
  client: Queryable,
  actor: Actor | null,
  entry: AuditRecord,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, before,
       after, request_id, ip)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
    [
      actor?.user.id ?? null,
      actor ? 'USER' : 'SYSTEM',
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      actor?.requestId ?? null,
      actor?.ip ?? null,
    ],
  );
}
