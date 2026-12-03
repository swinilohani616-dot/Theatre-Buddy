import { Inject, Injectable } from '@nestjs/common';
import type {
  GroupRecommendationRequest,
  GroupRecommendationResponse,
  SeatType,
} from '@theatre-buddy/contracts';
import { recommend, type SeatNode } from '@theatre-buddy/group-seating';
import { sql } from 'drizzle-orm';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';
import { DomainError } from '../../platform/http/domain-error.js';

interface ShowRow {
  id: string;
  on_sale: boolean;
  availability_version: string | number;
  currency: string;
}

interface SeatRow {
  id: string;
  label: string;
  row_key: string;
  row_label: string;
  row_order: number;
  section_key: string;
  segment: number;
  seat_index: number;
  x: number;
  z: number;
  category_id: string;
  price_minor: string | null;
  view_score: number;
  seat_type: SeatType;
  available: boolean;
}

/**
 * Loads one show's seat graph from live inventory and runs the pure recommender
 * (docs/06). Recommendations are advice only: seats are not held, so the hold step
 * (Phase 6) re-checks availability.
 */
@Injectable()
export class GroupSeatingService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async recommend(
    showId: string,
    request: GroupRecommendationRequest,
  ): Promise<GroupRecommendationResponse> {
    const shows = await this.db.execute(sql`
      SELECT s.id, (s.status = 'ON_SALE' AND s.starts_at > now()) AS on_sale,
             s.availability_version, v.currency
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN venues v ON v.id = h.venue_id
      JOIN events e ON e.id = s.event_id
      WHERE s.id = ${showId} AND s.status <> 'SCHEDULED' AND s.layout_id IS NOT NULL
        AND v.status = 'ACTIVE' AND e.status = 'PUBLISHED'`);
    const show = shows.rows[0] as ShowRow | undefined;
    if (!show) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
    if (!show.on_sale) throw new DomainError('SHOW_NOT_ON_SALE');

    // Expired holds count as free: expiry is a predicate on the database clock (docs/07 §1).
    const seats = await this.db.execute(sql`
      SELECT st.id, st.display_label AS label, r.id AS row_key, r.label AS row_label,
             r.sort_order AS row_order, st.section_id AS section_key, st.segment_no AS segment,
             st.seat_index_in_row AS seat_index, st.x_m AS x, st.z_m AS z, st.category_id,
             p.price_minor, st.view_score, st.seat_type,
             (ss.status = 'AVAILABLE' OR (ss.status = 'HELD' AND ss.held_until <= now())) AS available
      FROM show_seats ss
      JOIN seats st ON st.id = ss.seat_id
      JOIN layout_rows r ON r.id = st.row_id
      LEFT JOIN show_category_prices p ON p.show_id = ss.show_id AND p.category_id = ss.category_id
      WHERE ss.show_id = ${showId}`);

    const nodes: SeatNode[] = (seats.rows as unknown as SeatRow[]).map((row) => ({
      id: row.id,
      label: row.label,
      rowKey: row.row_key,
      rowLabel: row.row_label,
      rowOrder: Number(row.row_order),
      sectionKey: row.section_key,
      segment: Number(row.segment),
      index: Number(row.seat_index),
      x: Number(row.x),
      z: Number(row.z),
      categoryId: row.category_id,
      priceMinor: row.price_minor === null ? null : Number(row.price_minor),
      viewScore: Number(row.view_score),
      type: row.seat_type,
      available: row.available,
    }));

    const result = recommend(nodes, request);
    return {
      availabilityVersion: Number(show.availability_version),
      fallbackUsed: result.fallbackUsed,
      recommendations: result.recommendations.map(({ totalMinor, ...rest }) => ({
        ...rest,
        total: { amountMinor: totalMinor, currency: show.currency },
      })),
    };
  }
}
