import { DomainError } from '../../../platform/http/domain-error.js';
import {
  currentVersion,
  expireTakenOverHolds,
  lockSeats,
  publishHoldEvent,
  publishSeatChanges,
  seatLabels,
} from '../infrastructure/holds.repo.js';
import type { TxClient } from '../infrastructure/transaction.js';

export interface SeatBlockChange {
  /** Seats whose state changed; seats already in the wanted state are left alone. */
  changedSeatIds: string[];
  version: number;
}

/**
 * Blocks seats of a show (house seats, broken seats; docs/04 §11) inside the caller's
 * transaction (open it with `inReservationTransaction`). Same rules as a customer hold
 * (docs/07 §4): the seats are locked in seat_id order with FOR UPDATE and checked under the
 * lock, all-or-nothing, and the show row is touched last by the version bump, whose outbox
 * delta (`X`) lets every open seat map update live.
 *
 * A seat held by a live hold or booked is refused (SEAT_UNAVAILABLE), so a block can never
 * take a seat from a customer. A seat whose hold has lapsed is free (expiry is a predicate,
 * docs/07 §1): its hold is closed like when a customer takes it over. Already blocked seats
 * are skipped, so retries are harmless.
 */
export async function blockSeats(
  client: TxClient,
  input: {
    showId: string;
    seatIds: readonly string[];
    reason: string;
    note: string | null;
    blockedBy: string;
  },
): Promise<SeatBlockChange> {
  const locked = await lockSeats(client, input.showId, input.seatIds);
  assertAllInShow(
    input.seatIds,
    locked.map((s) => s.seatId),
  );

  const taken = locked.filter((s) => s.status !== 'BLOCKED' && !s.available);
  if (taken.length > 0) {
    const ids = taken.map((s) => s.seatId).sort();
    const labels = await seatLabels(client, ids);
    throw new DomainError('SEAT_UNAVAILABLE', {
      detail: `${labels.join(', ')} ${labels.length === 1 ? 'is' : 'are'} reserved or booked by a customer. Only free seats can be blocked.`,
      meta: {
        unavailableSeatIds: ids,
        availabilityVersion: await currentVersion(client, input.showId),
      },
    });
  }

  const toBlock = locked.filter((s) => s.status !== 'BLOCKED');
  if (toBlock.length === 0) {
    return { changedSeatIds: [], version: await currentVersion(client, input.showId) };
  }
  const seatIds = toBlock.map((s) => s.seatId).sort();

  // Holds whose lapsed seats we take become EXPIRED, and their owners are told.
  const lapsed = [...new Set(toBlock.flatMap((s) => (s.holdId ? [s.holdId] : [])))];
  for (const victim of await expireTakenOverHolds(client, lapsed)) {
    await publishHoldEvent(client, victim.holdId, 'hold.expired', {
      showId: victim.showId,
      releasedSeatIds: victim.seatIds,
    });
  }

  // The UPDATE repeats the availability predicate (cannot fail while we hold the row locks).
  const { rowCount } = await client.query(
    `UPDATE show_seats
     SET status = 'BLOCKED', hold_id = NULL, held_until = NULL, updated_at = now()
     WHERE show_id = $1 AND seat_id = ANY($2::uuid[])
       AND (status = 'AVAILABLE' OR (status = 'HELD' AND held_until <= now()))`,
    [input.showId, seatIds],
  );
  if (rowCount !== seatIds.length) {
    throw new Error(`Blocked ${rowCount} of ${seatIds.length} locked seats`);
  }
  await client.query(
    `INSERT INTO show_seat_blocks (show_id, seat_id, reason, note, blocked_by)
     SELECT $1, unnest($2::uuid[]), $3::seat_block_reason, $4, $5`,
    [input.showId, seatIds, input.reason, input.note, input.blockedBy],
  );
  const version = await publishSeatChanges(
    client,
    input.showId,
    seatIds.map((id) => [id, 'X']),
  );
  return { changedSeatIds: seatIds, version };
}

/**
 * Puts blocked seats back on sale, with the same lock order and a live delta (`A`). Seats that
 * are not blocked are skipped.
 */
export async function unblockSeats(
  client: TxClient,
  input: { showId: string; seatIds: readonly string[] },
): Promise<SeatBlockChange> {
  const locked = await lockSeats(client, input.showId, input.seatIds);
  assertAllInShow(
    input.seatIds,
    locked.map((s) => s.seatId),
  );
  const seatIds = locked
    .filter((s) => s.status === 'BLOCKED')
    .map((s) => s.seatId)
    .sort();
  if (seatIds.length === 0) {
    return { changedSeatIds: [], version: await currentVersion(client, input.showId) };
  }
  await client.query(
    `UPDATE show_seats SET status = 'AVAILABLE', updated_at = now()
     WHERE show_id = $1 AND seat_id = ANY($2::uuid[]) AND status = 'BLOCKED'`,
    [input.showId, seatIds],
  );
  await client.query(
    `DELETE FROM show_seat_blocks WHERE show_id = $1 AND seat_id = ANY($2::uuid[])`,
    [input.showId, seatIds],
  );
  const version = await publishSeatChanges(
    client,
    input.showId,
    seatIds.map((id) => [id, 'A']),
  );
  return { changedSeatIds: seatIds, version };
}

function assertAllInShow(requested: readonly string[], found: readonly string[]): void {
  const present = new Set(found);
  const missing = requested.filter((id) => !present.has(id));
  if (missing.length > 0) {
    throw new DomainError('SEATS_NOT_IN_SHOW', {
      detail: 'Some of those seats are not sold for this show.',
      meta: { unknownSeatIds: missing },
    });
  }
}
