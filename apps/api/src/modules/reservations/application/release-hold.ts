import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import { seatChanges } from '../domain/hold-policy.js';
import {
  endHold,
  lockHold,
  lockSeats,
  publishSeatChanges,
  releaseSeats,
} from '../infrastructure/holds.repo.js';
import { inReservationTransaction, type TxClient } from '../infrastructure/transaction.js';
import { assertOwned } from './shared.js';

/**
 * DELETE /holds/{holdId}: gives the seats back immediately. Idempotent: releasing a hold
 * that has already ended is a no-op. A hold in checkout belongs to the payment flow
 * (Phase 7) and cannot be released here.
 */
export async function releaseHold(
  pool: pg.Pool,
  input: { holdId: string; userId: string },
): Promise<void> {
  await inReservationTransaction(pool, async (client) => {
    const hold = await lockHold(client, input.holdId);
    assertOwned(hold, input.userId);
    if (hold.status === 'CHECKOUT') {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'These seats are in checkout. Cancel the payment to release them.',
      });
    }
    if (hold.status !== 'ACTIVE') return;
    await releaseLockedHold(client, hold.id, hold.showId, hold.live ? 'RELEASED' : 'EXPIRED');
  });
}

/**
 * Frees every seat still held by a hold the caller has locked, ends the hold and publishes
 * the change. Shared by release and the Phase 7 facade.
 */
export async function releaseLockedHold(
  client: TxClient,
  holdId: string,
  showId: string,
  status: 'RELEASED' | 'EXPIRED',
  reason: 'USER' | 'EXPIRED' | 'PAYMENT_FAILED' | 'SHOW_CANCELLED' = status === 'EXPIRED'
    ? 'EXPIRED'
    : 'USER',
): Promise<string[]> {
  await lockSeats(client, showId, [], holdId); // seat_id order, before changing them
  const released = await releaseSeats(client, showId, holdId);
  await endHold(client, holdId, status, reason);
  if (released.length > 0) await publishSeatChanges(client, showId, seatChanges([], released));
  return released;
}
