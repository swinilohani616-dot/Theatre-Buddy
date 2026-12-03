import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminUserBooking,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserStatus,
  SignInRecord,
  StaffAssignment,
  StaffRole,
  UserRole,
} from '@theatre-buddy/contracts';
import { sql, type SQL } from 'drizzle-orm';
import { DB } from '../../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../../platform/database/database.js';
import { decodeCursor, iso, likePattern, toIso, toPage, UUID_KEY } from '../shared/paging.js';

interface UserListRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: AdminUserStatus;
  created_at: string;
  last_login_at: string | null;
  staff_role_count: number;
}

interface UserDetailRow extends UserListRow {
  phone: string | null;
  email_verified_at: string | null;
  locked_until: string | null;
  updated_at: string;
}

interface BookingRow {
  id: string;
  booking_ref: string;
  status: string;
  total_minor: string;
  currency: string;
  created_at: string;
  event_title: string;
  venue_name: string;
  starts_at: string;
  timezone: string;
}

const RECENT_BOOKINGS = 5;
const RECENT_SIGN_INS = 5;

function toListItem(row: UserListRow): AdminUserListItem {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    createdAt: toIso(row.created_at),
    lastLoginAt: iso(row.last_login_at),
    staffRoleCount: Number(row.staff_role_count),
  };
}

function toBooking(row: BookingRow): AdminUserBooking {
  return {
    bookingId: row.id,
    bookingRef: row.booking_ref,
    status: row.status,
    total: { amountMinor: Number(row.total_minor), currency: row.currency },
    createdAt: toIso(row.created_at),
    eventTitle: row.event_title,
    venueName: row.venue_name,
    startsAt: toIso(row.starts_at),
    timezone: row.timezone,
  };
}

/** Columns shared by the list and the detail. Deleted accounts are never shown. */
const USER_COLUMNS = sql`
  u.id, u.email::text AS email, u.full_name, u.role::text AS role, u.status::text AS status,
  u.created_at, u.last_login_at,
  (SELECT count(*)::int FROM venue_staff_roles r WHERE r.user_id = u.id) AS staff_role_count`;

const BOOKING_SELECT = sql`
  SELECT b.id, b.booking_ref, b.status::text AS status, b.total_minor, b.currency, b.created_at,
         e.title AS event_title, v.name AS venue_name, s.starts_at, v.timezone
  FROM bookings b
  JOIN shows s ON s.id = b.show_id
  JOIN events e ON e.id = s.event_id
  JOIN halls h ON h.id = s.hall_id
  JOIN venues v ON v.id = h.venue_id`;

/** Read side of admin user management (docs/04 §11). */
@Injectable()
export class AdminUsersRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(query: {
    q?: string | undefined;
    role?: UserRole | undefined;
    status?: AdminUserStatus | undefined;
    cursor?: string | undefined;
    limit: number;
  }): Promise<{ items: AdminUserListItem[]; nextCursor: string | null }> {
    const after = decodeCursor(query.cursor, UUID_KEY);
    const conditions: SQL[] = [sql`u.status <> 'DELETED'`];
    if (query.q) {
      const pattern = likePattern(query.q);
      conditions.push(sql`(u.email::text ILIKE ${pattern} OR u.full_name ILIKE ${pattern})`);
    }
    if (query.role) conditions.push(sql`u.role = ${query.role}`);
    if (query.status) conditions.push(sql`u.status = ${query.status}`);
    if (after) conditions.push(sql`u.id < ${after}`);

    // UUIDv7 ids are time-ordered, so "id descending" is "newest first".
    const result = await this.db.execute(sql`
      SELECT ${USER_COLUMNS} FROM users u
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY u.id DESC LIMIT ${query.limit + 1}`);
    const page = toPage(result.rows as unknown as UserListRow[], query.limit, (r) => r.id);
    return { items: page.items.map(toListItem), nextCursor: page.nextCursor };
  }

  async detail(userId: string): Promise<AdminUserDetail | undefined> {
    const result = await this.db.execute(sql`
      SELECT ${USER_COLUMNS}, u.phone, u.email_verified_at, u.locked_until, u.updated_at
      FROM users u WHERE u.id = ${userId} AND u.status <> 'DELETED'`);
    const row = result.rows[0] as unknown as UserDetailRow | undefined;
    if (!row) return undefined;

    const [staffRoles, bookingCounts, recent, signIns] = await Promise.all([
      this.staffAssignments(userId),
      this.db.execute(sql`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE status = 'CONFIRMED')::int AS confirmed
        FROM bookings WHERE user_id = ${userId}`),
      this.db.execute(sql`
        ${BOOKING_SELECT} WHERE b.user_id = ${userId}
        ORDER BY b.id DESC LIMIT ${RECENT_BOOKINGS}`),
      this.signIns(userId),
    ]);
    const counts = bookingCounts.rows[0] as { total: number; confirmed: number };

    return {
      ...toListItem(row),
      phone: row.phone,
      emailVerifiedAt: iso(row.email_verified_at),
      lockedUntil:
        row.locked_until && Date.parse(toIso(row.locked_until)) > Date.now()
          ? toIso(row.locked_until)
          : null,
      updatedAt: toIso(row.updated_at),
      staffRoles,
      bookings: {
        total: counts.total,
        confirmed: counts.confirmed,
        recent: (recent.rows as unknown as BookingRow[]).map(toBooking),
      },
      signIns: signIns.records,
      activeSessionCount: signIns.activeCount,
    };
  }

  async staffAssignments(userId: string, db: DbOrTx = this.db): Promise<StaffAssignment[]> {
    const result = await db.execute(sql`
      SELECT r.id, r.venue_id, v.name AS venue_name, c.name AS city_name,
             r.role::text AS role, r.created_at
      FROM venue_staff_roles r
      JOIN venues v ON v.id = r.venue_id
      JOIN cities c ON c.id = v.city_id
      WHERE r.user_id = ${userId}
      ORDER BY v.name, r.role`);
    return (
      result.rows as unknown as {
        id: string;
        venue_id: string;
        venue_name: string;
        city_name: string;
        role: StaffRole;
        created_at: string;
      }[]
    ).map((r) => ({
      id: r.id,
      venueId: r.venue_id,
      venueName: r.venue_name,
      cityName: r.city_name,
      role: r.role,
      grantedAt: toIso(r.created_at),
    }));
  }

  /**
   * Recent sign-ins. Each login starts a refresh-session family and every silent refresh adds
   * a row to it, so a family's first row is the sign-in and its last row the latest activity.
   */
  private async signIns(userId: string): Promise<{ records: SignInRecord[]; activeCount: number }> {
    const result = await this.db.execute(sql`
      WITH families AS (
        SELECT family_id,
               min(created_at) AS signed_in_at,
               max(created_at) AS last_active_at,
               (array_agg(user_agent ORDER BY created_at))[1] AS user_agent,
               (array_agg(host(ip) ORDER BY created_at))[1] AS ip,
               bool_or(revoked_at IS NULL AND rotated_at IS NULL AND expires_at > now()) AS active,
               max(revoke_reason) AS revoke_reason
        FROM refresh_sessions WHERE user_id = ${userId}
        GROUP BY family_id
      )
      SELECT *, count(*) FILTER (WHERE active) OVER ()::int AS active_count
      FROM families ORDER BY signed_in_at DESC LIMIT ${RECENT_SIGN_INS}`);
    const rows = result.rows as unknown as {
      signed_in_at: string;
      last_active_at: string;
      user_agent: string | null;
      ip: string | null;
      active: boolean;
      revoke_reason: string | null;
      active_count: number;
    }[];
    return {
      records: rows.map((r) => ({
        signedInAt: toIso(r.signed_in_at),
        lastActiveAt: toIso(r.last_active_at),
        userAgent: r.user_agent,
        ip: r.ip,
        active: r.active,
        revokeReason: r.revoke_reason,
      })),
      activeCount: rows[0]?.active_count ?? 0,
    };
  }

  async bookings(
    userId: string,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<{ items: AdminUserBooking[]; nextCursor: string | null }> {
    const after = decodeCursor(query.cursor, UUID_KEY);
    const result = await this.db.execute(sql`
      ${BOOKING_SELECT}
      WHERE b.user_id = ${userId} ${after ? sql`AND b.id < ${after}` : sql``}
      ORDER BY b.id DESC LIMIT ${query.limit + 1}`);
    const page = toPage(result.rows as unknown as BookingRow[], query.limit, (r) => r.id);
    return { items: page.items.map(toBooking), nextCursor: page.nextCursor };
  }

  async exists(userId: string): Promise<boolean> {
    const result = await this.db.execute(
      sql`SELECT 1 FROM users WHERE id = ${userId} AND status <> 'DELETED'`,
    );
    return result.rows.length > 0;
  }
}
