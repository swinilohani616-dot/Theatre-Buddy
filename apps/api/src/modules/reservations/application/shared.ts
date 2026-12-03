import { DomainError } from '../../../platform/http/domain-error.js';
import {
  currentVersion,
  seatLabels,
  type LockedHold,
  type ShowForSale,
} from '../infrastructure/holds.repo.js';
import type { TxClient } from '../infrastructure/transaction.js';

/** The identity holds are keyed by (docs/03 §6). Guests would be `g:<sessionId>`. */
export const ownerKeyOf = (userId: string) => `u:${userId}`;

export function assertShowOnSale(show: ShowForSale | undefined): asserts show is ShowForSale {
  if (!show) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
  if (!show.onSale) {
    throw new DomainError('SHOW_NOT_ON_SALE', {
      detail: 'Tickets for this show are no longer on sale.',
    });
  }
}

/** 409 SEAT_UNAVAILABLE with the seats and the version the client should refresh to. */
export async function seatUnavailable(
  client: TxClient,
  showId: string,
  seatIds: string[],
): Promise<DomainError> {
  const labels = await seatLabels(client, seatIds);
  const list = labels.join(', ');
  return new DomainError('SEAT_UNAVAILABLE', {
    detail:
      labels.length === 1
        ? `${list} was just taken by another customer.`
        : `${list} were just taken by another customer.`,
    meta: {
      unavailableSeatIds: [...seatIds].sort(),
      availabilityVersion: await currentVersion(client, showId),
    },
  });
}

/**
 * A row lock could not be obtained within lock_timeout: another customer is taking those
 * seats right now. Reported as a conflict; the client refreshes the map.
 */
export function lockTimeoutError(seatIds: string[]): DomainError {
  return new DomainError('SEAT_UNAVAILABLE', {
    detail: 'Those seats are being reserved by someone else right now.',
    meta: { unavailableSeatIds: [], contendedSeatIds: seatIds },
  });
}

/**
 * Ownership is enforced in the query result: another customer's hold is reported as
 * NOT_FOUND, so hold ids cannot be probed (docs/08 §4.10).
 */
export function assertOwned(
  hold: LockedHold | undefined,
  userId: string,
): asserts hold is LockedHold {
  if (!hold || hold.userId !== userId) {
    throw new DomainError('NOT_FOUND', { detail: 'Reservation not found.' });
  }
}

/** The hold must be ACTIVE and not lapsed for it to be changed or extended. */
export function assertActive(hold: LockedHold): void {
  if (hold.status !== 'ACTIVE' || !hold.live) {
    throw new DomainError('HOLD_EXPIRED', {
      detail: 'Your reservation has ended. Choose your seats again.',
      meta: { holdId: hold.id },
    });
  }
}
