import { Inject, Injectable } from '@nestjs/common';
import type { Box, Layout, SeatMap, SeatStateCode, ViewMetrics } from '@theatre-buddy/contracts';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  hallLayouts,
  halls,
  layoutElements,
  layoutRows,
  layoutSections,
  screens,
  seatCategories,
  seats,
} from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';

@Injectable()
export class LayoutReader {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Venue that owns a layout (for authorization). */
  async venueOfLayout(layoutId: string): Promise<{ venueId: string; status: string } | undefined> {
    const [row] = await this.db
      .select({ venueId: halls.venueId, status: hallLayouts.status })
      .from(hallLayouts)
      .innerJoin(halls, eq(halls.id, hallLayouts.hallId))
      .where(eq(hallLayouts.id, layoutId));
    return row;
  }

  /** Full layout in the shape of `layoutSchema`. `publicOnly` hides drafts. */
  async load(layoutId: string, publicOnly: boolean): Promise<Layout | undefined> {
    const [layout] = await this.db.select().from(hallLayouts).where(eq(hallLayouts.id, layoutId));
    if (!layout || (publicOnly && layout.status === 'DRAFT')) return undefined;

    const [screen] = await this.db.select().from(screens).where(eq(screens.layoutId, layoutId));
    const sectionRows = await this.db
      .select()
      .from(layoutSections)
      .where(eq(layoutSections.layoutId, layoutId))
      .orderBy(asc(layoutSections.sortOrder));
    const rows = await this.db
      .select()
      .from(layoutRows)
      .where(eq(layoutRows.layoutId, layoutId))
      .orderBy(asc(layoutRows.sortOrder));
    const seatRows = await this.db
      .select()
      .from(seats)
      .where(eq(seats.layoutId, layoutId))
      .orderBy(asc(seats.zM), asc(seats.rowId), asc(seats.seatIndexInRow));
    const elements = await this.db
      .select()
      .from(layoutElements)
      .where(eq(layoutElements.layoutId, layoutId));
    const categoryIds = [...new Set(seatRows.map((s) => s.categoryId))];
    const categories = categoryIds.length
      ? await this.db
          .select()
          .from(seatCategories)
          .where(inArray(seatCategories.id, categoryIds))
          .orderBy(asc(seatCategories.sortOrder))
      : [];

    return {
      id: layout.id,
      hallId: layout.hallId,
      version: layout.version,
      geometryHash: layout.geometryHash,
      hall: { widthM: layout.widthM, depthM: layout.depthM, heightM: layout.heightM },
      screen: {
        type: screen!.screenType,
        widthM: screen!.widthM,
        heightM: screen!.heightM,
        bottomElevationM: screen!.bottomElevationM,
        curvatureRadiusM: screen!.curvatureRadiusM,
      },
      sections: sectionRows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        floorLevel: s.floorLevel,
      })),
      rows: rows.map((r) => ({
        id: r.id,
        sectionId: r.sectionId,
        label: r.label,
        sortOrder: r.sortOrder,
        floorElevationM: r.floorElevationM,
        zM: r.zM,
      })),
      seats: seatRows.map((s) => ({
        id: s.id,
        rowId: s.rowId,
        sectionId: s.sectionId,
        categoryId: s.categoryId,
        label: s.displayLabel,
        number: s.seatNumber,
        indexInRow: s.seatIndexInRow,
        segment: s.segmentNo,
        type: s.seatType,
        position: { x: s.xM, y: s.yM, z: s.zM },
        rotationYDeg: s.rotationYDeg,
        widthM: s.widthM,
        depthM: s.depthM,
        eyeHeightM: s.eyeHeightM,
        sellable: s.isSellable,
        viewScore: s.viewScore,
        viewMetrics: s.viewMetrics as ViewMetrics,
      })),
      elements: elements.map((e) => ({
        type: e.elementType,
        box: e.box as Box,
        blocksView: e.blocksView,
      })),
      categories: categories.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        colorHex: c.colorHex,
      })),
    };
  }

  /**
   * Seat states for a publicly visible show (docs/04 §5). Expired holds are reported as
   * available: expiry is a predicate on the database clock, not an event (docs/07 §1).
   * Seats missing from the inventory (not sellable) are absent; clients show them as unavailable.
   */
  async seatMap(showId: string): Promise<SeatMap | undefined> {
    const result = await this.db.execute(sql`
      SELECT s.id, s.layout_id, s.availability_version,
             to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS server_time
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN venues v ON v.id = h.venue_id
      JOIN events e ON e.id = s.event_id
      WHERE s.id = ${showId} AND s.status <> 'SCHEDULED' AND s.layout_id IS NOT NULL
        AND v.status = 'ACTIVE' AND e.status = 'PUBLISHED'`);
    const show = result.rows[0] as
      | {
          id: string;
          layout_id: string;
          availability_version: string | number;
          server_time: string;
        }
      | undefined;
    if (!show) return undefined;

    const states = await this.db.execute(sql`
      SELECT seat_id,
             CASE
               WHEN status = 'BOOKED' THEN 'B'
               WHEN status = 'BLOCKED' THEN 'X'
               WHEN status = 'HELD' AND held_until > now() THEN 'H'
               ELSE 'A'
             END AS code
      FROM show_seats WHERE show_id = ${showId}`);
    return {
      showId: show.id,
      layoutId: show.layout_id,
      version: Number(show.availability_version),
      serverTime: show.server_time,
      seats: (states.rows as { seat_id: string; code: SeatStateCode }[]).map((r) => [
        r.seat_id,
        r.code,
      ]),
    };
  }
}
