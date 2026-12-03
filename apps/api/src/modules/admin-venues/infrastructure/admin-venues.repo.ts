import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminCity,
  AdminHallSummary,
  AdminSeatCategory,
  AdminVenueListQuery,
  AdminVenueSummary,
  Amenity,
  LayoutSpec,
  LayoutVersion,
  StaffRole,
} from '@theatre-buddy/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { DB } from '../../../platform/database/database.module.js';
import type { Database } from '../../../platform/database/database.js';
import type { VenueCursor } from '../domain/venue-cursor.js';

/**
 * Read-only SQL for the admin theatre pages. Unlike discovery, every status is visible
 * (DRAFT and INACTIVE theatres, inactive halls, draft layouts); callers pass the scope.
 */

/** `v.id IN (…)` for a staff scope, TRUE for platform admins, FALSE for an empty scope. */
export function venueFilter(venueIds: string[] | null, column: SQL = sql`v.id`): SQL {
  if (venueIds === null) return sql`TRUE`;
  if (venueIds.length === 0) return sql`FALSE`;
  return sql`${column} IN (${sql.join(
    venueIds.map((id) => sql`${id}`),
    sql`, `,
  )})`;
}

const iso = (value: Date | string) => new Date(value).toISOString();

export interface VenueRecord {
  id: string;
  slug: string;
  name: string;
  venue_type: AdminVenueSummary['venueType'];
  status: AdminVenueSummary['status'];
  city_id: string;
  city_name: string;
  address_line1: string;
  address_line2: string | null;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  currency: string;
  tax_rate_bps: number;
  convenience_fee_minor: string;
  hold_ttl_seconds: number;
  amenities: string;
  image_url: string | null;
  description: string | null;
  updated_at: Date;
}

/** PostgreSQL returns enum arrays as their text form, e.g. `{IMAX,PARKING}`. */
export function parsePgArray(value: string | string[] | null): string[] {
  if (Array.isArray(value)) return value;
  if (!value || value === '{}') return [];
  return value.slice(1, -1).split(',');
}

@Injectable()
export class AdminVenuesRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  private async rows<T>(query: SQL): Promise<T[]> {
    const result = await this.db.execute(query);
    return result.rows as T[];
  }

  /** Every venue role the user holds, grouped by venue. */
  async staffRoles(userId: string): Promise<Map<string, StaffRole[]>> {
    const rows = await this.rows<{ venue_id: string; role: StaffRole }>(sql`
      SELECT venue_id, role FROM venue_staff_roles WHERE user_id = ${userId}`);
    const roles = new Map<string, StaffRole[]>();
    for (const row of rows) roles.set(row.venue_id, [...(roles.get(row.venue_id) ?? []), row.role]);
    return roles;
  }

  async listVenues(
    venueIds: string[] | null,
    query: AdminVenueListQuery,
    after: VenueCursor | null,
  ): Promise<AdminVenueSummary[]> {
    const conditions: SQL[] = [venueFilter(venueIds)];
    if (query.status) conditions.push(sql`v.status = ${query.status}`);
    if (query.cityId) conditions.push(sql`v.city_id = ${query.cityId}`);
    if (query.q) {
      // Name or address contains the text (trigram index on name), case-insensitive.
      const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conditions.push(sql`(v.name ILIKE ${like} OR v.address_line1 ILIKE ${like})`);
    }
    if (after) conditions.push(sql`(v.name, v.id) > (${after.name}, ${after.id}::uuid)`);

    const rows = await this.rows<{
      id: string;
      slug: string;
      name: string;
      venue_type: AdminVenueSummary['venueType'];
      status: AdminVenueSummary['status'];
      city_id: string;
      city_name: string;
      address_line1: string;
      updated_at: Date;
      hall_count: string;
      halls_with_layout: string;
    }>(sql`
      SELECT v.id, v.slug, v.name, v.venue_type, v.status, v.city_id, c.name AS city_name,
             v.address_line1, v.updated_at,
             (SELECT count(*) FROM halls h WHERE h.venue_id = v.id) AS hall_count,
             (SELECT count(*) FROM halls h WHERE h.venue_id = v.id AND h.active_layout_id IS NOT NULL)
               AS halls_with_layout
      FROM venues v JOIN cities c ON c.id = v.city_id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY v.name, v.id
      LIMIT ${query.limit + 1}`);
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      venueType: r.venue_type,
      status: r.status,
      city: { id: r.city_id, name: r.city_name },
      addressLine1: r.address_line1,
      hallCount: Number(r.hall_count),
      hallsWithLayout: Number(r.halls_with_layout),
      updatedAt: iso(r.updated_at),
    }));
  }

  async findVenue(venueId: string): Promise<VenueRecord | undefined> {
    const [row] = await this.rows<VenueRecord>(sql`
      SELECT v.*, c.name AS city_name FROM venues v JOIN cities c ON c.id = v.city_id
      WHERE v.id = ${venueId}`);
    return row;
  }

  async halls(venueId: string): Promise<AdminHallSummary[]> {
    const rows = await this.rows<HallRow>(
      sql`${HALL_SELECT} WHERE h.venue_id = ${venueId} ORDER BY h.name`,
    );
    return rows.map(toHallSummary);
  }

  async findHall(hallId: string): Promise<(AdminHallSummary & { venueId: string }) | undefined> {
    const [row] = await this.rows<HallRow>(sql`${HALL_SELECT} WHERE h.id = ${hallId}`);
    return row && { ...toHallSummary(row), venueId: row.venue_id };
  }

  async seatCategories(venueId: string): Promise<AdminSeatCategory[]> {
    const rows = await this.rows<{
      id: string;
      code: string;
      name: string;
      color_hex: string;
      sort_order: number;
    }>(sql`
      SELECT id, code, name, color_hex, sort_order FROM seat_categories
      WHERE venue_id = ${venueId} ORDER BY sort_order, name`);
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      colorHex: r.color_hex,
      sortOrder: r.sort_order,
    }));
  }

  async cities(): Promise<AdminCity[]> {
    const rows = await this.rows<{
      id: string;
      name: string;
      region: string;
      country_code: string;
      timezone: string;
    }>(sql`SELECT id, name, region, country_code, timezone FROM cities ORDER BY name`);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      region: r.region,
      countryCode: r.country_code,
      timezone: r.timezone,
    }));
  }

  /** Newest first. */
  async layoutVersions(hallId: string): Promise<LayoutVersion[]> {
    const rows = await this.rows<{
      id: string;
      version: number;
      status: LayoutVersion['status'];
      seat_count: number;
      created_at: Date;
      published_at: Date | null;
      created_by: string | null;
      active: boolean;
    }>(sql`
      SELECT l.id, l.version, l.status, l.seat_count, l.created_at, l.published_at,
             u.full_name AS created_by, (h.active_layout_id = l.id) IS TRUE AS active
      FROM hall_layouts l
      JOIN halls h ON h.id = l.hall_id
      LEFT JOIN users u ON u.id = l.created_by
      WHERE l.hall_id = ${hallId}
      ORDER BY l.version DESC`);
    return rows.map((r) => ({
      id: r.id,
      version: r.version,
      status: r.status,
      seatCount: r.seat_count,
      createdAt: iso(r.created_at),
      publishedAt: r.published_at ? iso(r.published_at) : null,
      createdBy: r.created_by,
      active: r.active,
    }));
  }

  async layoutSpec(layoutId: string): Promise<
    | {
        id: string;
        hallId: string;
        venueId: string;
        version: number;
        status: LayoutVersion['status'];
        spec: LayoutSpec;
      }
    | undefined
  > {
    const [row] = await this.rows<{
      id: string;
      hall_id: string;
      venue_id: string;
      version: number;
      status: LayoutVersion['status'];
      spec: LayoutSpec;
    }>(sql`
      SELECT l.id, l.hall_id, h.venue_id, l.version, l.status, l.spec
      FROM hall_layouts l JOIN halls h ON h.id = l.hall_id
      WHERE l.id = ${layoutId}`);
    return (
      row && {
        id: row.id,
        hallId: row.hall_id,
        venueId: row.venue_id,
        version: row.version,
        status: row.status,
        spec: row.spec,
      }
    );
  }
}

interface HallRow {
  id: string;
  venue_id: string;
  name: string;
  formats: string;
  status: AdminHallSummary['status'];
  layout_id: string | null;
  layout_version: number | null;
  layout_seat_count: number | null;
  draft_count: string;
}

const HALL_SELECT = sql`
  SELECT h.id, h.venue_id, h.name, h.formats, h.status,
         l.id AS layout_id, l.version AS layout_version, l.seat_count AS layout_seat_count,
         (SELECT count(*) FROM hall_layouts d WHERE d.hall_id = h.id AND d.status = 'DRAFT')
           AS draft_count
  FROM halls h LEFT JOIN hall_layouts l ON l.id = h.active_layout_id`;

function toHallSummary(row: HallRow): AdminHallSummary {
  return {
    id: row.id,
    name: row.name,
    formats: parsePgArray(row.formats) as AdminHallSummary['formats'],
    status: row.status,
    activeLayout:
      row.layout_id === null
        ? null
        : { id: row.layout_id, version: row.layout_version!, seatCount: row.layout_seat_count! },
    draftCount: Number(row.draft_count),
  };
}

export const amenitiesOf = (record: VenueRecord) => parsePgArray(record.amenities) as Amenity[];
