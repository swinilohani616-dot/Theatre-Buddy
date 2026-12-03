import { MAX_SEATS_PER_BOOKING, type Hold } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  claimSeats,
  exceedsSeatLimit,
  normalizeSeatIds,
  seatChanges,
} from '../domain/hold-policy.js';
import {
  addHoldItems,
  expireTakenOverHolds,
  findShowForSale,
  lockHold,
  lockSeats,
  publishHoldEvent,
  publishSeatChanges,
  readHoldView,
  releaseSeats,
  removeHoldItems,
  setHoldSeatCount,
  takeSeats,
} from '../infrastructure/holds.repo.js';
import { inReservationTransaction } from '../infrastructure/transaction.js';
import {
  assertActive,
  assertOwned,
  assertShowOnSale,
  lockTimeoutError,
  seatUnavailable,
} from './shared.js';

/**
 * PUT /holds/{holdId}/seats (docs/07 §5): replaces the hold's seat set in one transaction.
 * Seats in both sets are kept, the rest are released, new ones are acquired. The expiry is
 * unchanged. On any conflict the transaction rolls back and the old hold is untouched.
 */
export async function replaceHoldSeats(
  pool: pg.Pool,
  input: { holdId: string; userId: string; seatIds: string[] },
): Promise<Hold> {
  const seatIds = normalizeSeatIds(input.seatIds);
  if (exceedsSeatLimit(seatIds.length)) {
    throw new DomainError('TOO_MANY_SEATS', {
      detail: `You can reserve up to ${MAX_SEATS_PER_BOOKING} seats in one booking.`,
      meta: { maxSeats: MAX_SEATS_PER_BOOKING },
    });
  }
  return inReservationTransaction(
    pool,
    async (client) => {
      const hold = await lockHold(client, input.holdId);
      assertOwned(hold, input.userId);
      assertActive(hold);
      assertShowOnSale(await findShowForSale(client, hold.showId));

      // Lock the union of the hold's current seats and the requested ones, in seat_id order.
      const locked = await lockSeats(client, hold.showId, seatIds, hold.id);
      const claim = claimSeats(seatIds, locked, hold.id);
      if (claim.kept.length + claim.toRelease.length !== hold.seatCount) {
        // Some of the hold's seats were swept: the hold has effectively expired.
        throw new DomainError('HOLD_EXPIRED', {
          detail: 'Your reservation has ended. Choose your seats again.',
          meta: { holdId: hold.id },
        });
      }
      if (claim.missing.length > 0) {
        throw new DomainError('SEATS_NOT_IN_SHOW', {
          detail: 'Some of those seats are not part of this show.',
          meta: { unknownSeatIds: claim.missing },
        });
      }
      if (claim.unavailable.length > 0) {
        throw await seatUnavailable(client, hold.showId, claim.unavailable);
      }
      if (claim.toTake.length === 0 && claim.toRelease.length === 0) {
        return (await readHoldView(client, hold.id))!; // same seats: nothing to do
      }

      const expired = await expireTakenOverHolds(client, claim.takenOverHoldIds);
      for (const victim of expired) {
        await publishHoldEvent(client, victim.holdId, 'hold.expired', {
          showId: victim.showId,
          releasedSeatIds: victim.seatIds,
        });
      }
      const released = await releaseSeats(client, hold.showId, hold.id, claim.toRelease);
      await removeHoldItems(client, hold.id, claim.toRelease);
      const taken = await takeSeats(client, hold.showId, hold.id, claim.toTake);
      if (taken !== claim.toTake.length || released.length !== claim.toRelease.length) {
        throw new Error(`Hold ${hold.id}: seat replacement did not apply cleanly`);
      }
      await addHoldItems(client, hold.id, hold.showId, claim.toTake);
      await setHoldSeatCount(client, hold.id, seatIds.length);
      await publishSeatChanges(client, hold.showId, seatChanges(claim.toTake, claim.toRelease));
      return (await readHoldView(client, hold.id))!;
    },
    { onLockTimeout: () => lockTimeoutError(seatIds) },
  );
}
