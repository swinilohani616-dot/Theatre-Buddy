import { describe, expect, it } from 'vitest';
import {
  createHoldRequestSchema,
  ERROR_CATALOG,
  idempotencyKeySchema,
  seatStatusChangedSchema,
  showSubscribeSchema,
} from './index.js';

const SEAT = '0190f0a0-0000-7000-8000-000000000001';

describe('hold contracts', () => {
  it('accepts unique seat ids and rejects repeats or an empty list', () => {
    expect(createHoldRequestSchema.safeParse({ seatIds: [SEAT] }).success).toBe(true);
    expect(createHoldRequestSchema.safeParse({ seatIds: [SEAT, SEAT.toUpperCase()] }).success).toBe(
      false,
    );
    expect(createHoldRequestSchema.safeParse({ seatIds: [] }).success).toBe(false);
  });

  it('accepts UUID idempotency keys and rejects unsafe ones', () => {
    expect(idempotencyKeySchema.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(idempotencyKeySchema.safeParse('short').success).toBe(false);
    expect(idempotencyKeySchema.safeParse('has spaces in it').success).toBe(false);
  });

  it('maps hold errors to the documented statuses', () => {
    expect(ERROR_CATALOG.SEAT_UNAVAILABLE.status).toBe(409);
    expect(ERROR_CATALOG.IDEMPOTENCY_KEY_REUSED.status).toBe(422);
    expect(ERROR_CATALOG.IDEMPOTENCY_IN_PROGRESS.status).toBe(409);
    expect(ERROR_CATALOG.TOO_MANY_SEATS.status).toBe(422);
  });
});

describe('realtime contracts', () => {
  it('validates subscriptions and deltas', () => {
    expect(showSubscribeSchema.safeParse({ showId: SEAT, knownVersion: 3 }).success).toBe(true);
    expect(showSubscribeSchema.safeParse({ showId: 'nope' }).success).toBe(false);
    expect(
      seatStatusChangedSchema.safeParse({ showId: 's', version: 4, changes: [[SEAT, 'M']] })
        .success,
    ).toBe(false); // M is derived on the client, never sent
  });
});
