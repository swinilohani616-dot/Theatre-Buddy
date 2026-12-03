import { MAX_SEATS_PER_BOOKING, type SeatStateCode } from '@theatre-buddy/contracts';

/**
 * Pure reservation rules (docs/07). The SQL repeats the availability predicate under the
 * row lock; these functions decide what to do with the locked rows.
 */

/** A `show_seats` row as read under `FOR UPDATE`. */
export interface LockedSeat {
  seatId: string;
  status: 'AVAILABLE' | 'HELD' | 'BOOKED' | 'BLOCKED';
  holdId: string | null;
  /** `status = 'AVAILABLE' OR (status = 'HELD' AND held_until <= now())`, evaluated by PostgreSQL. */
  available: boolean;
}

export interface SeatClaim {
  /** Requested seats that are not in the show's inventory. */
  missing: string[];
  /** Requested seats that someone else holds or that are booked or blocked. */
  unavailable: string[];
  /** Seats to take now (requested, not already held by `ownHoldId`). */
  toTake: string[];
  /** Seats the hold keeps (requested and already held by `ownHoldId`). */
  kept: string[];
  /** Seats the hold gives back (held by `ownHoldId`, not requested). */
  toRelease: string[];
  /** Holds whose expired seats are being taken over: they become EXPIRED. */
  takenOverHoldIds: string[];
}

/**
 * Classifies locked rows against a request. With `ownHoldId` (replacing a hold's seats),
 * seats the hold already owns count as available and unrequested ones are released.
 * The outcome is all-or-nothing: callers proceed only when `missing` and `unavailable`
 * are both empty.
 */
export function claimSeats(
  requested: readonly string[],
  locked: readonly LockedSeat[],
  ownHoldId?: string,
): SeatClaim {
  const byId = new Map(locked.map((row) => [row.seatId, row]));
  const wanted = new Set(requested);
  const claim: SeatClaim = {
    missing: [],
    unavailable: [],
    toTake: [],
    kept: [],
    toRelease: [],
    takenOverHoldIds: [],
  };
  const takenOver = new Set<string>();
  for (const seatId of requested) {
    const row = byId.get(seatId);
    if (!row) {
      claim.missing.push(seatId);
    } else if (ownHoldId !== undefined && row.status === 'HELD' && row.holdId === ownHoldId) {
      claim.kept.push(seatId);
    } else if (row.available) {
      claim.toTake.push(seatId);
      if (row.status === 'HELD' && row.holdId && row.holdId !== ownHoldId) {
        takenOver.add(row.holdId);
      }
    } else {
      claim.unavailable.push(seatId);
    }
  }
  if (ownHoldId !== undefined) {
    for (const row of locked) {
      if (row.status === 'HELD' && row.holdId === ownHoldId && !wanted.has(row.seatId)) {
        claim.toRelease.push(row.seatId);
      }
    }
  }
  claim.takenOverHoldIds = [...takenOver].sort();
  return claim;
}

/** True when the number of seats is above the per-booking limit (docs/04 §7: TOO_MANY_SEATS). */
export function exceedsSeatLimit(count: number, limit = MAX_SEATS_PER_BOOKING): boolean {
  return count > limit;
}

/** The seat-change list published with a version bump: taken seats `H`, released `A`. */
export function seatChanges(
  taken: readonly string[],
  released: readonly string[],
): [string, SeatStateCode][] {
  return [
    ...released.map((id): [string, SeatStateCode] => [id, 'A']),
    ...taken.map((id): [string, SeatStateCode] => [id, 'H']),
  ];
}

/** Canonical form of a seat set: lower-case, sorted (the order locks are taken in). */
export function normalizeSeatIds(seatIds: readonly string[]): string[] {
  return [...new Set(seatIds.map((id) => id.toLowerCase()))].sort();
}
