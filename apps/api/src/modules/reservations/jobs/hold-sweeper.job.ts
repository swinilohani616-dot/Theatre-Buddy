import { HOLD_EXPIRING_NOTICE_SECONDS } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { publishHoldEvent, publishSeatChanges } from '../infrastructure/holds.repo.js';
import { inReservationTransaction, isoSql } from '../infrastructure/transaction.js';

const BATCH = 1000;

export interface SweepResult {
  releasedSeats: number;
  expiredHolds: number;
  expiringNotices: number;
  showsChanged: number;
}

/**
 * The hold sweeper (docs/07 §8.1), run every 15 s by the worker leader. Correctness never
 * depends on it (an expired hold is already available to everyone); it makes the release
 * visible: seats go back to AVAILABLE, holds become EXPIRED, and realtime events go out.
 *
 * Every lock it takes is SKIP LOCKED, so it never waits on, or deadlocks with, a customer's
 * transaction. Rows it skips are picked up on the next pass. Holds in CHECKOUT are left to
 * the booking-expiry job (Phase 7), which reconciles payments first.
 */
export async function sweepExpiredHolds(pool: pg.Pool): Promise<SweepResult> {
  const total: SweepResult = {
    releasedSeats: 0,
    expiredHolds: 0,
    expiringNotices: 0,
    showsChanged: 0,
  };
  for (;;) {
    const batch = await inReservationTransaction(pool, sweepBatch);
    total.releasedSeats += batch.releasedSeats;
    total.expiredHolds += batch.expiredHolds;
    total.expiringNotices += batch.expiringNotices;
    total.showsChanged += batch.showsChanged;
    if (batch.releasedSeats < BATCH && batch.expiredHolds < BATCH) return total;
  }
}

async function sweepBatch(client: pg.PoolClient | pg.Client): Promise<SweepResult> {
  // 1. Lapsed seats back to AVAILABLE, re-checking the predicate under the lock.
  const seats = await client.query<{ show_id: string; seat_id: string }>(
    `WITH expired AS (
       SELECT ss.show_id, ss.seat_id
       FROM show_seats ss
       JOIN seat_holds h ON h.id = ss.hold_id AND h.status <> 'CHECKOUT'
       WHERE ss.status = 'HELD' AND ss.held_until <= now()
       ORDER BY ss.held_until
       LIMIT $1
       FOR UPDATE OF ss SKIP LOCKED
     )
     UPDATE show_seats s
     SET status = 'AVAILABLE', hold_id = NULL, held_until = NULL, updated_at = now()
     FROM expired e
     WHERE s.show_id = e.show_id AND s.seat_id = e.seat_id
       AND s.status = 'HELD' AND s.held_until <= now()
     RETURNING s.show_id, s.seat_id`,
    [BATCH],
  );

  // 2. Lapsed ACTIVE holds become EXPIRED (including holds whose seats were taken over).
  const holds = await client.query<{ id: string; show_id: string; seat_ids: string[] }>(
    `WITH lapsed AS (
       SELECT id FROM seat_holds
       WHERE status = 'ACTIVE' AND expires_at <= now()
       ORDER BY expires_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE seat_holds h
     SET status = 'EXPIRED', released_at = now(), release_reason = 'EXPIRED'
     FROM lapsed l WHERE h.id = l.id
     RETURNING h.id, h.show_id,
       ARRAY(SELECT i.seat_id::text FROM seat_hold_items i
             WHERE i.hold_id = h.id AND i.removed_at IS NULL ORDER BY i.seat_id) AS seat_ids`,
    [BATCH],
  );
  for (const hold of holds.rows) {
    await publishHoldEvent(client, hold.id, 'hold.expired', {
      showId: hold.show_id,
      releasedSeatIds: hold.seat_ids,
    });
  }

  // 3. "Your reservation ends in a minute" notices, once per expiry time (an extension
  //    moves the expiry, so the notice is sent again for the new time).
  const soon = await client.query<{ id: string; expires_at: string; seconds_left: number }>(
    `WITH soon AS (
       SELECT id FROM seat_holds
       WHERE status = 'ACTIVE' AND expires_at > now()
         AND expires_at <= now() + make_interval(secs => $1)
         AND expiring_notice_for IS DISTINCT FROM expires_at
       FOR UPDATE SKIP LOCKED
     )
     UPDATE seat_holds h SET expiring_notice_for = h.expires_at
     FROM soon WHERE h.id = soon.id
     RETURNING h.id, ${isoSql('h.expires_at')} AS expires_at,
               ceil(extract(epoch FROM h.expires_at - clock_timestamp()))::int AS seconds_left`,
    [HOLD_EXPIRING_NOTICE_SECONDS],
  );
  for (const hold of soon.rows) {
    await publishHoldEvent(client, hold.id, 'hold.expiring', {
      expiresAt: hold.expires_at,
      secondsLeft: Math.max(0, hold.seconds_left),
    });
  }

  // 4. One version bump and seat delta per show, last, in show-id order.
  const byShow = new Map<string, string[]>();
  for (const row of seats.rows) {
    byShow.set(row.show_id, [...(byShow.get(row.show_id) ?? []), row.seat_id]);
  }
  for (const showId of [...byShow.keys()].sort()) {
    const released = byShow.get(showId)!.sort();
    await publishSeatChanges(
      client,
      showId,
      released.map((id) => [id, 'A']),
    );
  }

  return {
    releasedSeats: seats.rowCount ?? 0,
    expiredHolds: holds.rowCount ?? 0,
    expiringNotices: soon.rowCount ?? 0,
    showsChanged: byShow.size,
  };
}
