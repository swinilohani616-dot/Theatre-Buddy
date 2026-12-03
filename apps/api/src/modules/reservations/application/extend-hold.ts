import type { Hold } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  extendHold as extendHoldRow,
  lockHold,
  lockSeats,
  readHoldView,
} from '../infrastructure/holds.repo.js';
import { inReservationTransaction } from '../infrastructure/transaction.js';
import { assertActive, assertOwned } from './shared.js';

const expired = (holdId: string) =>
  new DomainError('HOLD_EXPIRED', {
    detail: 'Your reservation has ended. Choose your seats again.',
    meta: { holdId },
  });

/**
 * POST /holds/{holdId}/extend: the one-time +2 minutes, capped at 20 minutes after the hold
 * was created (docs/07 §2). Races with the sweeper resolve consistently (docs/07 §8.1): the
 * seats are locked and re-checked here, so the hold is either extended and kept, or
 * already released and the caller gets HOLD_EXPIRED, never both.
 */
export async function extendHold(
  pool: pg.Pool,
  input: { holdId: string; userId: string },
): Promise<Hold> {
  return inReservationTransaction(pool, async (client) => {
    const hold = await lockHold(client, input.holdId);
    assertOwned(hold, input.userId);
    assertActive(hold);
    // Lock the hold's seats (seat_id order). If the sweeper released any of them first,
    // the hold is gone even though its row was still ACTIVE a moment ago.
    const seats = await lockSeats(client, hold.showId, [], hold.id);
    const stillHeld = seats.filter(
      (s) => s.status === 'HELD' && s.holdId === hold.id && !s.available,
    );
    if (stillHeld.length !== hold.seatCount) throw expired(hold.id);

    if (!(await extendHoldRow(client, hold.id))) {
      throw new DomainError('EXTENSION_LIMIT', {
        detail: 'This reservation has already been extended as far as it can be.',
        meta: { holdId: hold.id },
      });
    }
    return (await readHoldView(client, hold.id))!;
  });
}
