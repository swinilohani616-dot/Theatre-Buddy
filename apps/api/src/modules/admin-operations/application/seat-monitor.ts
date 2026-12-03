import type {
  BlockSeatsRequest,
  OccupiedSeat,
  SeatBlockResult,
  SeatMap,
  SeatStateCode,
  ShowOccupancy,
  UnblockSeatsRequest,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Actor } from '../../audit/audit.service.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import {
  blockSeats,
  inReservationTransaction,
  unblockSeats,
  type TxClient,
} from '../../reservations/index.js';
import { recordAudit } from '../infrastructure/audit-sql.js';
import { iso } from '../infrastructure/cursor.js';
import type { VenueScope } from './venue-scope.js';

interface MonitoredShow {
  id: string;
  venueId: string;
  status: string;
  /** The show's frozen layout, or the hall's current one before sales open. */
  layoutId: string | null;
  version: number;
  hasInventory: boolean;
}

async function loadShow(db: Queryable, showId: string): Promise<MonitoredShow> {
  const { rows } = await db.query<{
    id: string;
    venue_id: string;
    status: string;
    layout_id: string | null;
    version: string;
    has_inventory: boolean;
  }>(
    `SELECT s.id, h.venue_id, s.status::text AS status,
            coalesce(s.layout_id, h.active_layout_id) AS layout_id,
            s.availability_version AS version,
            EXISTS (SELECT 1 FROM show_seats ss WHERE ss.show_id = s.id) AS has_inventory
     FROM shows s JOIN halls h ON h.id = s.hall_id WHERE s.id = $1`,
    [showId],
  );
  const row = rows[0];
  if (!row) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
  return {
    id: row.id,
    venueId: row.venue_id,
    status: row.status,
    layoutId: row.layout_id,
    version: Number(row.version),
    hasInventory: row.has_inventory,
  };
}

/**
 * GET /admin/shows/{id}/seat-map: the same shape as the public seat map (so the customer
 * seat-map components and live deltas work unchanged), for every show an admin may see,
 * including shows not yet on sale. Before the show has a seat inventory, every sellable seat
 * of the layout is reported available.
 */
export async function adminSeatMap(
  db: Queryable,
  scope: VenueScope,
  showId: string,
): Promise<SeatMap> {
  const show = await loadShow(db, showId);
  scope.assertCanView(show.venueId);
  if (!show.layoutId) {
    throw new DomainError('NOT_FOUND', { detail: 'This hall has no seat layout yet.' });
  }
  const { rows } = await db.query<{ seat_id: string; code: SeatStateCode; server_time: string }>(
    show.hasInventory
      ? `SELECT seat_id,
                CASE WHEN status = 'BOOKED' THEN 'B'
                     WHEN status = 'BLOCKED' THEN 'X'
                     WHEN status = 'HELD' AND held_until > now() THEN 'H'
                     ELSE 'A' END AS code
         FROM show_seats WHERE show_id = $1`
      : `SELECT id AS seat_id, 'A' AS code FROM seats WHERE layout_id = $1 AND is_sellable`,
    [show.hasInventory ? showId : show.layoutId],
  );
  const { rows: clock } = await db.query<{ now: string }>(
    `SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS now`,
  );
  return {
    showId,
    layoutId: show.layoutId,
    version: show.version,
    serverTime: clock[0]!.now,
    seats: rows.map((r) => [r.seat_id, r.code]),
  };
}

/** GET /admin/shows/{id}/occupancy: counts, and who holds, booked or blocked each seat. */
export async function showOccupancy(
  db: Queryable,
  scope: VenueScope,
  showId: string,
): Promise<ShowOccupancy> {
  const show = await loadShow(db, showId);
  scope.assertCanView(show.venueId);
  const { rows: byCategory } = await db.query<{
    category_id: string;
    name: string;
    total: number;
    available: number;
    held: number;
    booked: number;
    blocked: number;
  }>(
    `SELECT c.id AS category_id, c.name,
            count(*)::int AS total,
            count(*) FILTER (WHERE ss.status = 'AVAILABLE'
                             OR (ss.status = 'HELD' AND ss.held_until <= now()))::int AS available,
            count(*) FILTER (WHERE ss.status = 'HELD' AND ss.held_until > now())::int AS held,
            count(*) FILTER (WHERE ss.status = 'BOOKED')::int AS booked,
            count(*) FILTER (WHERE ss.status = 'BLOCKED')::int AS blocked
     FROM show_seats ss JOIN seat_categories c ON c.id = ss.category_id
     WHERE ss.show_id = $1
     GROUP BY c.id, c.name, c.sort_order
     ORDER BY c.sort_order, c.name`,
    [showId],
  );
  const { rows: seats } = await db.query<{
    seat_id: string;
    label: string;
    state: 'H' | 'B' | 'X';
    hold_id: string | null;
    held_until: Date | null;
    hold_status: string | null;
    holder_email: string | null;
    booking_id: string | null;
    booking_ref: string | null;
    booking_email: string | null;
    reason: 'HOUSE_SEAT' | 'BROKEN' | 'OTHER' | null;
    note: string | null;
    blocked_at: Date | null;
    blocked_by: string | null;
  }>(
    `SELECT ss.seat_id, st.display_label AS label,
            CASE WHEN ss.status = 'BOOKED' THEN 'B' WHEN ss.status = 'BLOCKED' THEN 'X'
                 ELSE 'H' END AS state,
            ss.hold_id, ss.held_until, h.status::text AS hold_status,
            hu.email::text AS holder_email,
            coalesce(b.id, hb.id) AS booking_id, coalesce(b.booking_ref, hb.booking_ref) AS booking_ref,
            b.contact_email::text AS booking_email,
            blk.reason::text AS reason, blk.note,
            coalesce(blk.blocked_at, ss.updated_at) AS blocked_at, bu.email::text AS blocked_by
     FROM show_seats ss
     JOIN seats st ON st.id = ss.seat_id
     LEFT JOIN seat_holds h ON h.id = ss.hold_id
     LEFT JOIN users hu ON hu.id = h.user_id
     LEFT JOIN bookings hb ON hb.hold_id = h.id AND hb.status = 'PENDING_PAYMENT'
     LEFT JOIN bookings b ON b.id = ss.booking_id
     LEFT JOIN show_seat_blocks blk ON blk.show_id = ss.show_id AND blk.seat_id = ss.seat_id
     LEFT JOIN users bu ON bu.id = blk.blocked_by
     WHERE ss.show_id = $1
       AND (ss.status IN ('BOOKED', 'BLOCKED') OR (ss.status = 'HELD' AND ss.held_until > now()))
     ORDER BY st.display_label`,
    [showId],
  );
  const counts = byCategory.reduce(
    (sum, c) => ({
      total: sum.total + c.total,
      available: sum.available + c.available,
      held: sum.held + c.held,
      booked: sum.booked + c.booked,
      blocked: sum.blocked + c.blocked,
    }),
    { total: 0, available: 0, held: 0, booked: 0, blocked: 0 },
  );
  return {
    showId,
    version: show.version,
    counts,
    byCategory: byCategory.map((c) => ({
      categoryId: c.category_id,
      name: c.name,
      total: c.total,
      available: c.available,
      held: c.held,
      booked: c.booked,
      blocked: c.blocked,
    })),
    seats: seats.map((s): OccupiedSeat => {
      if (s.state === 'B') {
        return {
          state: 'B',
          seatId: s.seat_id,
          label: s.label,
          bookingId: s.booking_id!,
          bookingRef: s.booking_ref!,
          customerEmail: s.booking_email!,
        };
      }
      if (s.state === 'X') {
        return {
          state: 'X',
          seatId: s.seat_id,
          label: s.label,
          // Seats blocked without a record (data fixes, before Phase 8B) have no reason.
          reason: s.reason ?? 'OTHER',
          note: s.reason ? s.note : 'No reason was recorded for this block.',
          blockedAt: iso(s.blocked_at!),
          blockedBy: s.blocked_by,
        };
      }
      return {
        state: 'H',
        seatId: s.seat_id,
        label: s.label,
        holdId: s.hold_id!,
        heldUntil: iso(s.held_until!),
        holdStatus: s.hold_status ?? 'ACTIVE',
        customerEmail: s.holder_email,
        bookingId: s.booking_id,
        bookingRef: s.booking_ref,
      };
    }),
  };
}

/** Shows whose seats may be blocked: anything not yet over. */
const BLOCKABLE = new Set(['SCHEDULED', 'ON_SALE', 'SALES_CLOSED']);

/**
 * A show that has not opened sales has no seat inventory yet. Blocking a seat there freezes
 * the hall's current layout for the show and creates the inventory, exactly as opening sales
 * would (which then adds nothing, ON CONFLICT DO NOTHING). The show row is locked first here,
 * unlike the engine's order (show last), but no customer can touch a show before it is on
 * sale, so nothing waits in the other order; if sales opened in between, the status re-check
 * under the lock sees it and the normal path below applies.
 */
async function ensureInventory(client: TxClient, showId: string): Promise<void> {
  const { rows } = await client.query<{ has: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM show_seats WHERE show_id = $1) AS has`,
    [showId],
  );
  if (rows[0]!.has) return;
  const { rows: shows } = await client.query<{ status: string; layout_id: string | null }>(
    `SELECT s.status::text AS status, coalesce(s.layout_id, h.active_layout_id) AS layout_id
     FROM shows s JOIN halls h ON h.id = s.hall_id WHERE s.id = $1 FOR UPDATE OF s`,
    [showId],
  );
  const show = shows[0]!;
  if (!show.layout_id) {
    throw new DomainError('LAYOUT_REQUIRED', {
      detail: 'Publish a seat layout for this hall before blocking seats.',
    });
  }
  await client.query(`UPDATE shows SET layout_id = $2 WHERE id = $1 AND layout_id IS NULL`, [
    showId,
    show.layout_id,
  ]);
  await client.query(
    `INSERT INTO show_seats (show_id, seat_id, category_id, status)
     SELECT $1, s.id, s.category_id, 'AVAILABLE'
     FROM seats s WHERE s.layout_id = $2 AND s.is_sellable
     ON CONFLICT DO NOTHING`,
    [showId, show.layout_id],
  );
}

/** Lock contention on a seat means a customer is taking it right now: report it as taken. */
const busy = (seatIds: readonly string[]) => () =>
  new DomainError('SEAT_UNAVAILABLE', {
    detail: 'A customer is reserving one of those seats right now. Refresh and try again.',
    meta: { unavailableSeatIds: [], contendedSeatIds: [...seatIds] },
  });

/** POST /admin/shows/{id}/seats/block (house seats, broken seats), audited. */
export async function blockShowSeats(
  pool: pg.Pool,
  scope: VenueScope,
  actor: Actor,
  showId: string,
  input: BlockSeatsRequest,
): Promise<SeatBlockResult> {
  const show = await loadShow(pool, showId);
  scope.assertCanManage(show.venueId);
  if (!BLOCKABLE.has(show.status)) {
    throw new DomainError('INVALID_STATE_TRANSITION', {
      detail: 'Seats can only be blocked for a show that is not over or cancelled.',
    });
  }
  return inReservationTransaction(
    pool,
    async (client) => {
      await ensureInventory(client, showId);
      const result = await blockSeats(client, {
        showId,
        seatIds: input.seatIds,
        reason: input.reason,
        note: input.note || null,
        blockedBy: actor.user.id,
      });
      if (result.changedSeatIds.length > 0) {
        await recordAudit(client, actor, {
          action: 'show.seats.block',
          entityType: 'show',
          entityId: showId,
          after: { seatIds: result.changedSeatIds, reason: input.reason, note: input.note ?? null },
        });
      }
      return result;
    },
    { onLockTimeout: busy(input.seatIds) },
  );
}

/** POST /admin/shows/{id}/seats/unblock, audited. */
export async function unblockShowSeats(
  pool: pg.Pool,
  scope: VenueScope,
  actor: Actor,
  showId: string,
  input: UnblockSeatsRequest,
): Promise<SeatBlockResult> {
  const show = await loadShow(pool, showId);
  scope.assertCanManage(show.venueId);
  return inReservationTransaction(
    pool,
    async (client) => {
      const { rows: before } = await client.query<{ seat_id: string; reason: string }>(
        `SELECT seat_id, reason::text AS reason FROM show_seat_blocks
         WHERE show_id = $1 AND seat_id = ANY($2::uuid[])`,
        [showId, input.seatIds],
      );
      const result = await unblockSeats(client, { showId, seatIds: input.seatIds });
      if (result.changedSeatIds.length > 0) {
        await recordAudit(client, actor, {
          action: 'show.seats.unblock',
          entityType: 'show',
          entityId: showId,
          before: before.map((b) => ({ seatId: b.seat_id, reason: b.reason })),
          after: { seatIds: result.changedSeatIds },
        });
      }
      return result;
    },
    { onLockTimeout: busy(input.seatIds) },
  );
}
