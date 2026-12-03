import { DomainError } from '../../../platform/http/domain-error.js';
import {
  expireTakenOverHolds,
  lockHold,
  lockSeats,
  publishSeatChanges,
} from '../infrastructure/holds.repo.js';
import type { TxClient } from '../infrastructure/transaction.js';
import { releaseLockedHold } from './release-hold.js';
import { assertOwned } from './shared.js';

/**
 * Facade for the booking flow (Phase 7, docs/07 §6–§7). Each function runs inside the
 * caller's transaction (open it with `inReservationTransaction`) and follows the engine's
 * lock order: hold row, then seat rows in seat_id order, then the show row last.
 */

export interface CheckoutHold {
  holdId: string;
  showId: string;
  createdAt: string;
  seats: { seatId: string; categoryId: string; label: string }[];
}

const holdExpired = (holdId: string) =>
  new DomainError('HOLD_EXPIRED', {
    detail: 'Your reservation has ended. Choose your seats again.',
    meta: { holdId },
  });

/**
 * Locks an ACTIVE, unexpired hold owned by `userId` and all of its seats, verifying that
 * every seat is still held by it. Throws NOT_FOUND (not the owner) or HOLD_EXPIRED.
 */
export async function lockHoldForCheckout(
  client: TxClient,
  input: { holdId: string; userId: string },
): Promise<CheckoutHold> {
  const hold = await lockHold(client, input.holdId);
  assertOwned(hold, input.userId);
  if (hold.status !== 'ACTIVE' || !hold.live) throw holdExpired(hold.id);
  const locked = await lockSeats(client, hold.showId, [], hold.id);
  const held = locked.filter((s) => s.status === 'HELD' && s.holdId === hold.id && !s.available);
  if (held.length !== hold.seatCount) throw holdExpired(hold.id);
  const { rows } = await client.query<{
    seat_id: string;
    category_id: string;
    label: string;
    created_at: string;
  }>(
    `SELECT ss.seat_id, ss.category_id, st.display_label AS label,
            to_char(h.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
     FROM show_seats ss
     JOIN seats st ON st.id = ss.seat_id
     JOIN seat_holds h ON h.id = ss.hold_id
     WHERE ss.show_id = $1 AND ss.hold_id = $2 AND ss.status = 'HELD'
     ORDER BY ss.seat_id`,
    [hold.showId, hold.id],
  );
  return {
    holdId: hold.id,
    showId: hold.showId,
    createdAt: rows[0]!.created_at,
    seats: rows.map((r) => ({ seatId: r.seat_id, categoryId: r.category_id, label: r.label })),
  };
}

/**
 * ACTIVE → CHECKOUT after `lockHoldForCheckout`: the hold now lasts until the payment
 * deadline, and its seats stay held for `graceSeconds` more to absorb slow webhooks.
 * Seats remain HELD to everyone else, so no version bump is needed (docs/07 §6).
 */
export async function moveHoldToCheckout(
  client: TxClient,
  input: { holdId: string; paymentDeadline: Date; graceSeconds: number },
): Promise<void> {
  await client.query(
    `UPDATE seat_holds SET status = 'CHECKOUT', expires_at = $2 WHERE id = $1 AND status = 'ACTIVE'`,
    [input.holdId, input.paymentDeadline],
  );
  await client.query(
    `UPDATE show_seats SET held_until = $2::timestamptz + make_interval(secs => $3), updated_at = now()
     WHERE hold_id = $1 AND status = 'HELD'`,
    [input.holdId, input.paymentDeadline, input.graceSeconds],
  );
}

/**
 * Payment confirmed: the hold's seats become BOOKED for `bookingId`, the hold becomes
 * CONVERTED, and the change (`B`) is published with a version bump. Only rows still HELD
 * by this hold are converted; if any seat is gone, nothing changes and HOLD_EXPIRED is
 * thrown so the caller can run the late-payment path (docs/07 §8.3).
 */
export async function convertHoldToBooking(
  client: TxClient,
  input: { holdId: string; bookingId: string },
): Promise<{ showId: string; seatIds: string[] }> {
  const hold = await lockHold(client, input.holdId);
  if (!hold || !(hold.status === 'CHECKOUT' || (hold.status === 'ACTIVE' && hold.live))) {
    throw holdExpired(input.holdId);
  }
  const locked = await lockSeats(client, hold.showId, [], hold.id);
  if (locked.length !== hold.seatCount) throw holdExpired(hold.id);
  const { rows } = await client.query<{ seat_id: string }>(
    `UPDATE show_seats
     SET status = 'BOOKED', booking_id = $3, hold_id = NULL, held_until = NULL, updated_at = now()
     WHERE show_id = $1 AND hold_id = $2 AND status = 'HELD'
     RETURNING seat_id`,
    [hold.showId, hold.id, input.bookingId],
  );
  const seatIds = rows.map((r) => r.seat_id).sort();
  await client.query(`UPDATE seat_holds SET status = 'CONVERTED' WHERE id = $1`, [hold.id]);
  await publishSeatChanges(
    client,
    hold.showId,
    seatIds.map((id) => [id, 'B']),
  );
  return { showId: hold.showId, seatIds };
}

/**
 * Releases a hold for the payment flow (user abandoned, payment failed, booking expired).
 * Works for ACTIVE and CHECKOUT holds; ended holds are a no-op. Returns the released seats.
 */
export async function releaseHoldForBooking(
  client: TxClient,
  input: { holdId: string; reason: 'USER' | 'PAYMENT_FAILED' | 'EXPIRED' | 'SHOW_CANCELLED' },
): Promise<string[]> {
  const hold = await lockHold(client, input.holdId);
  if (!hold || (hold.status !== 'ACTIVE' && hold.status !== 'CHECKOUT')) return [];
  return releaseLockedHold(
    client,
    hold.id,
    hold.showId,
    input.reason === 'EXPIRED' ? 'EXPIRED' : 'RELEASED',
    input.reason,
  );
}

/**
 * A confirmed booking is cancelled or refunded (docs/07 §3.1 BOOKED → AVAILABLE): its seats
 * are locked in seat_id order, given back, and the change (`A`) is published with a version
 * bump. Only rows still BOOKED for this booking are touched. Returns the freed seats.
 */
export async function releaseBookedSeats(
  client: TxClient,
  input: { showId: string; bookingId: string },
): Promise<string[]> {
  await client.query(
    `SELECT seat_id FROM show_seats WHERE show_id = $1 AND booking_id = $2
     ORDER BY seat_id FOR UPDATE`,
    [input.showId, input.bookingId],
  );
  const { rows } = await client.query<{ seat_id: string }>(
    `UPDATE show_seats
     SET status = 'AVAILABLE', booking_id = NULL, updated_at = now()
     WHERE show_id = $1 AND booking_id = $2 AND status = 'BOOKED'
     RETURNING seat_id`,
    [input.showId, input.bookingId],
  );
  const seatIds = rows.map((r) => r.seat_id).sort();
  if (seatIds.length > 0) {
    await publishSeatChanges(
      client,
      input.showId,
      seatIds.map((id) => [id, 'A']),
    );
  }
  return seatIds;
}

/**
 * Late payment for a booking whose hold already ended (docs/07 §8.3): try to book the same
 * seats again. Locks them in seat_id order (step 2 of the lock order; the booking's hold is
 * over, so there is no hold row to lock) and succeeds only if every seat is logically
 * available (free, or held by a hold whose time has run out). Holds whose lapsed seats are
 * taken over are closed like in create-hold. All-or-nothing: returns false and changes
 * nothing when any seat is gone.
 */
export async function rebookSeatsForLatePayment(
  client: TxClient,
  input: { showId: string; seatIds: readonly string[]; bookingId: string },
): Promise<boolean> {
  // A cancelled show sells nothing, even to a late payment (its seats are free again): the
  // caller refunds instead (Phase 8B). Plain read before the seat locks, like `findShowForSale`.
  const { rows } = await client.query<{ status: string }>(
    `SELECT status::text AS status FROM shows WHERE id = $1`,
    [input.showId],
  );
  if (rows[0]?.status === 'CANCELLED') return false;
  const locked = await lockSeats(client, input.showId, input.seatIds);
  if (locked.length !== input.seatIds.length || locked.some((s) => !s.available)) return false;
  const lapsedHolds = [...new Set(locked.flatMap((s) => (s.holdId ? [s.holdId] : [])))];
  const { rowCount } = await client.query(
    `UPDATE show_seats
     SET status = 'BOOKED', booking_id = $3, hold_id = NULL, held_until = NULL, updated_at = now()
     WHERE show_id = $1 AND seat_id = ANY($2::uuid[])
       AND (status = 'AVAILABLE' OR (status = 'HELD' AND held_until <= now()))`,
    [input.showId, input.seatIds, input.bookingId],
  );
  if (rowCount !== input.seatIds.length) {
    // Cannot happen while we hold the row locks; asserted anyway (belt and braces).
    throw new Error(`Re-booking took ${rowCount} of ${input.seatIds.length} locked seats`);
  }
  await expireTakenOverHolds(client, lapsedHolds);
  await publishSeatChanges(
    client,
    input.showId,
    [...input.seatIds].sort().map((id) => [id, 'B']),
  );
  return true;
}
