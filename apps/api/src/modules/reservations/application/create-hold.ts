import { MAX_SEATS_PER_BOOKING, type Hold } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { isPgError, PG } from '../../../platform/database/pg-errors.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  claimSeats,
  exceedsSeatLimit,
  normalizeSeatIds,
  seatChanges,
} from '../domain/hold-policy.js';
import {
  addHoldItems,
  endHold,
  expireTakenOverHolds,
  findShowForSale,
  insertHold,
  lockOwnersLiveHold,
  lockSeats,
  publishHoldEvent,
  publishSeatChanges,
  readHoldView,
  takeSeats,
} from '../infrastructure/holds.repo.js';
import {
  abandonIdempotent,
  beginIdempotent,
  completeIdempotent,
  requestHash,
} from '../infrastructure/idempotency.repo.js';
import { inReservationTransaction, type TxClient } from '../infrastructure/transaction.js';
import { assertShowOnSale, lockTimeoutError, ownerKeyOf, seatUnavailable } from './shared.js';

export interface CreateHoldInput {
  showId: string;
  userId: string;
  seatIds: string[];
  idempotencyKey: string;
}

export interface CreateHoldResult {
  status: number;
  hold: Hold;
  /** True when the response is a replay of an earlier request with the same key. */
  replayed: boolean;
}

/**
 * POST /shows/{showId}/holds (docs/07 §5). All-or-nothing: either every requested seat is
 * held by one new hold, or nothing changes. Retried requests with the same Idempotency-Key
 * return the original hold instead of acting twice.
 */
export async function createHold(pool: pg.Pool, input: CreateHoldInput): Promise<CreateHoldResult> {
  const seatIds = normalizeSeatIds(input.seatIds);
  if (exceedsSeatLimit(seatIds.length)) {
    throw new DomainError('TOO_MANY_SEATS', {
      detail: `You can reserve up to ${MAX_SEATS_PER_BOOKING} seats in one booking.`,
      meta: { maxSeats: MAX_SEATS_PER_BOOKING },
    });
  }
  const ownerKey = ownerKeyOf(input.userId);
  const hash = requestHash({ op: 'create-hold', showId: input.showId, seatIds });

  const begun = await beginIdempotent(pool, ownerKey, input.idempotencyKey, hash);
  if (begun.kind === 'replay') return replay(pool, begun.status, begun.body);

  try {
    const hold = await inReservationTransaction(
      pool,
      async (client) => {
        const created = await acquire(client, { ...input, seatIds, ownerKey });
        await completeIdempotent(client, ownerKey, input.idempotencyKey, 201, created);
        return created;
      },
      { onLockTimeout: () => lockTimeoutError(seatIds) },
    );
    return { status: 201, hold, replayed: false };
  } catch (error) {
    await abandonIdempotent(pool, ownerKey, input.idempotencyKey).catch(() => undefined);
    // Second guard at the data level: the hold for this key already exists (for example
    // the key's record expired). Return it rather than failing or creating another.
    if (isPgError(error, PG.UNIQUE_VIOLATION, 'seat_holds_owner_idempotency_unique')) {
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM seat_holds WHERE owner_key = $1 AND idempotency_key = $2`,
        [ownerKey, input.idempotencyKey],
      );
      const client = await pool.connect();
      try {
        const hold = existing.rows[0] && (await readHoldView(client, existing.rows[0].id));
        if (hold && hold.showId === input.showId) return { status: 201, hold, replayed: true };
      } finally {
        client.release();
      }
      throw new DomainError('IDEMPOTENCY_KEY_REUSED', { cause: error });
    }
    if (isPgError(error, PG.UNIQUE_VIOLATION, 'one_live_hold_per_owner_per_show')) {
      // Another request of the same owner created a hold between our check and insert.
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM seat_holds
         WHERE show_id = $1 AND owner_key = $2 AND status IN ('ACTIVE', 'CHECKOUT')`,
        [input.showId, ownerKey],
      );
      throw holdLimitReached(existing.rows[0]?.id, error);
    }
    throw error;
  }
}

async function acquire(
  client: TxClient,
  input: CreateHoldInput & { ownerKey: string },
): Promise<Hold> {
  // 1. The show must be on sale. Plain read: status changes are rare.
  const show = await findShowForSale(client, input.showId);
  assertShowOnSale(show);

  // 2. One live hold per owner per show. A lapsed one is closed here (lock order: own hold first).
  const own = await lockOwnersLiveHold(client, input.showId, input.ownerKey);
  if (own && (own.status === 'CHECKOUT' || own.live)) throw holdLimitReached(own.id);
  if (own) {
    await endHold(client, own.id, 'EXPIRED', 'EXPIRED');
    await publishHoldEvent(client, own.id, 'hold.expired', {
      showId: input.showId,
      releasedSeatIds: [],
    });
  }

  // 3. Lock the requested seats in seat_id order and check each one under the lock.
  const locked = await lockSeats(client, input.showId, input.seatIds);
  const claim = claimSeats(input.seatIds, locked);
  if (claim.missing.length > 0) {
    throw new DomainError('SEATS_NOT_IN_SHOW', {
      detail: 'Some of those seats are not part of this show.',
      meta: { unknownSeatIds: claim.missing },
    });
  }
  if (claim.unavailable.length > 0)
    throw await seatUnavailable(client, input.showId, claim.unavailable);

  // 4. Holds whose lapsed seats we take over become EXPIRED.
  const expired = await expireTakenOverHolds(client, claim.takenOverHoldIds);
  for (const victim of expired) {
    await publishHoldEvent(client, victim.holdId, 'hold.expired', {
      showId: victim.showId,
      releasedSeatIds: victim.seatIds,
    });
  }

  // 5. Create the hold and record what it covers.
  const { id: holdId } = await insertHold(client, {
    showId: input.showId,
    userId: input.userId,
    seatCount: input.seatIds.length,
    ttlSeconds: show.ttlSeconds,
    idempotencyKey: input.idempotencyKey,
  });
  await addHoldItems(client, holdId, input.showId, input.seatIds);

  // 6. Take the seats; the UPDATE re-checks availability (cannot fail while we hold the locks).
  const taken = await takeSeats(client, input.showId, holdId, input.seatIds);
  if (taken !== input.seatIds.length) {
    throw new Error(`Hold ${holdId}: took ${taken} of ${input.seatIds.length} locked seats`);
  }

  // 7. Version bump + outbox event, last.
  await publishSeatChanges(client, input.showId, seatChanges(input.seatIds, []));
  return (await readHoldView(client, holdId))!;
}

function holdLimitReached(existingHoldId: string | undefined, cause?: unknown): DomainError {
  return new DomainError('HOLD_LIMIT_REACHED', {
    detail: 'You already have seats reserved for this show. Change those seats instead.',
    ...(existingHoldId && { meta: { existingHoldId } }),
    cause,
  });
}

/** Replays a stored response, with a fresh `serverTime` so client countdowns stay correct. */
async function replay(pool: pg.Pool, status: number, body: unknown): Promise<CreateHoldResult> {
  const stored = body as Hold;
  const { rows } = await pool.query<{ now: string }>(
    `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS now`,
  );
  return { status, hold: { ...stored, serverTime: rows[0]!.now }, replayed: true };
}
