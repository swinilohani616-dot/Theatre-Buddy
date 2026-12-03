import { z } from 'zod';

/**
 * Seat holds (docs/04 §7, docs/07). A hold reserves seats for a few minutes while the
 * customer checks out. Holds are all-or-nothing and limited to one live hold per customer
 * per show; changing seats replaces the hold's seat set atomically.
 */

export const HOLD_STATUSES = ['ACTIVE', 'CHECKOUT', 'CONVERTED', 'RELEASED', 'EXPIRED'] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

/** Header carrying the client's idempotency key on POST /shows/{id}/holds (docs/04 §1). */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Keys are opaque strings (a UUID in practice), 8–64 printable characters. */
export const idempotencyKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_\-:.]{8,64}$/, 'Must be 8–64 letters, digits or - _ : .');

/**
 * Seat ids for a hold. The upper bound here only rejects absurd payloads; the business
 * limit (MAX_SEATS_PER_BOOKING) is enforced by the server with TOO_MANY_SEATS.
 */
const seatIdsSchema = z
  .array(z.uuid())
  .min(1)
  .max(100)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
    message: 'Seats must not repeat',
  });

export const createHoldRequestSchema = z.object({
  seatIds: seatIdsSchema,
  /** The seat-map version the customer saw. Advisory only: the database decides. */
  expectedVersion: z.number().int().min(0).optional(),
});
export type CreateHoldRequest = z.infer<typeof createHoldRequestSchema>;

export const replaceHoldSeatsRequestSchema = z.object({ seatIds: seatIdsSchema });
export type ReplaceHoldSeatsRequest = z.infer<typeof replaceHoldSeatsRequestSchema>;

/** The hold as returned by every hold endpoint. Times are ISO-8601 UTC. */
export const holdSchema = z.object({
  holdId: z.string(),
  status: z.enum(HOLD_STATUSES),
  showId: z.string(),
  seatIds: z.array(z.string()),
  expiresAt: z.string(),
  /** The database clock when the response was produced: clients derive countdowns from it. */
  serverTime: z.string(),
  /** The show's seat-map version after this operation. */
  availabilityVersion: z.number().int(),
  extensionsRemaining: z.number().int().min(0),
});
export type Hold = z.infer<typeof holdSchema>;

/** GET /shows/{showId}/my-hold: the caller's live hold on a show, if any. */
export const myHoldResponseSchema = z.object({ hold: holdSchema.nullable() });
export type MyHoldResponse = z.infer<typeof myHoldResponseSchema>;

/** Hold timing rules (docs/07 §2). TTLs come from the show or theatre. */
export const HOLD_EXTENSION_SECONDS = 120;
export const HOLD_MAX_EXTENSIONS = 1;
export const HOLD_ABSOLUTE_CAP_SECONDS = 20 * 60;
/** `hold:expiring` is sent this long before a hold expires. */
export const HOLD_EXPIRING_NOTICE_SECONDS = 60;

/** `meta` of a 409 SEAT_UNAVAILABLE problem. */
export const seatUnavailableMetaSchema = z.object({
  unavailableSeatIds: z.array(z.string()),
  /** Absent when the seats were merely contended (lock timeout): just refresh. */
  availabilityVersion: z.number().int().optional(),
});

/** `meta` of a 409 HOLD_LIMIT_REACHED problem. */
export const holdLimitMetaSchema = z.object({ existingHoldId: z.string() });
