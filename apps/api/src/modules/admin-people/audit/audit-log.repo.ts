import { Inject, Injectable } from '@nestjs/common';
import type {
  AuditDetail,
  AuditFacets,
  AuditListItem,
  AuditPage,
  auditQuerySchema,
} from '@theatre-buddy/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { DB } from '../../../platform/database/database.module.js';
import type { Database } from '../../../platform/database/database.js';
import { BIGINT_KEY, decodeCursor, likePattern, toIso, toPage } from '../shared/paging.js';

type AuditQuery = z.infer<typeof auditQuerySchema>;

interface AuditRow {
  id: string;
  created_at: string;
  actor_type: AuditListItem['actorType'];
  actor_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  request_id: string | null;
  ip: string | null;
}

const SELECT = sql`
  SELECT a.id::text AS id, a.created_at, a.actor_type::text AS actor_type,
         u.id AS actor_id, u.email::text AS actor_email, u.full_name AS actor_name,
         a.action, a.entity_type, a.entity_id, a.request_id, host(a.ip) AS ip`;

function toItem(row: AuditRow): AuditListItem {
  return {
    id: row.id,
    createdAt: toIso(row.created_at),
    actorType: row.actor_type,
    actor:
      row.actor_id && row.actor_email && row.actor_name !== null
        ? { id: row.actor_id, email: row.actor_email, fullName: row.actor_name }
        : null,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    requestId: row.request_id,
    ip: row.ip,
  };
}

/**
 * Audit rows that concern one theatre. `audit_logs` has no theatre column (writers record
 * the entity they changed), so the theatre is found through the entity: the theatre itself,
 * anything that belongs to it (halls, seat categories, layouts and shows of its halls,
 * bookings of those shows, coupons scoped to it), or a row whose before/after names it
 * (staff assignments record `venueId` / `assignment.venueId`).
 */
function theatreCondition(venueId: string): SQL {
  return sql`(
    (a.entity_type = 'venue' AND a.entity_id = ${venueId})
    OR (a.entity_type = 'hall' AND a.entity_id IN (
          SELECT id::text FROM halls WHERE venue_id = ${venueId}))
    OR (a.entity_type = 'seat_category' AND a.entity_id IN (
          SELECT id::text FROM seat_categories WHERE venue_id = ${venueId}))
    OR (a.entity_type = 'layout' AND a.entity_id IN (
          SELECT l.id::text FROM hall_layouts l JOIN halls h ON h.id = l.hall_id
          WHERE h.venue_id = ${venueId}))
    OR (a.entity_type = 'show' AND a.entity_id IN (
          SELECT s.id::text FROM shows s JOIN halls h ON h.id = s.hall_id
          WHERE h.venue_id = ${venueId}))
    OR (a.entity_type = 'booking' AND a.entity_id IN (
          SELECT b.id::text FROM bookings b JOIN shows s ON s.id = b.show_id
          JOIN halls h ON h.id = s.hall_id WHERE h.venue_id = ${venueId}))
    OR (a.entity_type = 'coupon' AND a.entity_id IN (
          SELECT id::text FROM coupons WHERE venue_id = ${venueId}))
    OR a.before ->> 'venueId' = ${venueId} OR a.after ->> 'venueId' = ${venueId}
    OR a.before -> 'assignment' ->> 'venueId' = ${venueId}
    OR a.after -> 'assignment' ->> 'venueId' = ${venueId}
  )`;
}

/** Read API over the append-only audit trail (docs/03 §8), newest first. */
@Injectable()
export class AuditLogRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(query: AuditQuery): Promise<AuditPage> {
    const after = decodeCursor(query.cursor, BIGINT_KEY);
    const where: SQL[] = [];
    if (query.actorUserId) where.push(sql`a.actor_user_id = ${query.actorUserId}`);
    if (query.actor) {
      const pattern = likePattern(query.actor);
      where.push(sql`(u.email::text ILIKE ${pattern} OR u.full_name ILIKE ${pattern})`);
    }
    if (query.action) {
      where.push(
        query.action.endsWith('.')
          ? sql`a.action LIKE ${`${query.action.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`
          : sql`a.action = ${query.action}`,
      );
    }
    if (query.entityType) where.push(sql`a.entity_type = ${query.entityType}`);
    if (query.entityId) where.push(sql`a.entity_id = ${query.entityId}`);
    if (query.venueId) where.push(theatreCondition(query.venueId));
    if (query.from) where.push(sql`a.created_at >= ${query.from}`);
    if (query.to) where.push(sql`a.created_at < ${query.to}`);
    if (after) where.push(sql`a.id < ${after}`);

    const result = await this.db.execute(sql`
      ${SELECT}
      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
      ${where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``}
      ORDER BY a.id DESC LIMIT ${query.limit + 1}`);
    const page = toPage(result.rows as unknown as AuditRow[], query.limit, (r) => r.id);
    return { items: page.items.map(toItem), nextCursor: page.nextCursor };
  }

  async detail(id: string): Promise<AuditDetail | undefined> {
    const result = await this.db.execute(sql`
      ${SELECT}, a.before, a.after
      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE a.id = ${id}`);
    const row = result.rows[0] as unknown as
      (AuditRow & { before: unknown; after: unknown }) | undefined;
    if (!row) return undefined;
    return { ...toItem(row), before: row.before ?? null, after: row.after ?? null };
  }

  /** Distinct actions and entity types, for the filter pickers. */
  async facets(): Promise<AuditFacets> {
    const [actions, types] = await Promise.all([
      this.db.execute(sql`SELECT DISTINCT action FROM audit_logs ORDER BY action LIMIT 500`),
      this.db.execute(
        sql`SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type LIMIT 200`,
      ),
    ]);
    return {
      actions: (actions.rows as { action: string }[]).map((r) => r.action),
      entityTypes: (types.rows as { entity_type: string }[]).map((r) => r.entity_type),
    };
  }
}
