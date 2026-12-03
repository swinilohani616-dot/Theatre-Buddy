import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { shows } from './catalog.js';
import { uuidv7Pk } from './columns.js';
import { users } from './identity.js';
import { seats } from './layouts.js';

export const holdStatus = pgEnum('hold_status', [
  'ACTIVE',
  'CHECKOUT',
  'CONVERTED',
  'RELEASED',
  'EXPIRED',
]);

/**
 * A customer's temporary claim on a set of seats for one show (docs/03 §6, docs/07).
 * The seats themselves are marked in `show_seats` (status HELD, hold_id, held_until);
 * this row records who holds them, until when, and why the hold ended.
 *
 * Owners are users today; `guest_session_id` exists so guest checkout (D3) can be enabled
 * without a schema change. `owner_key` is the single identity used by the uniqueness rules.
 */
export const seatHolds = pgTable(
  'seat_holds',
  {
    id: uuidv7Pk(),
    showId: uuid()
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    guestSessionId: uuid(),
    ownerKey: text()
      .notNull()
      .generatedAlwaysAs(sql`coalesce('u:' || user_id::text, 'g:' || guest_session_id::text)`),
    status: holdStatus().notNull().default('ACTIVE'),
    seatCount: smallint().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    extensionsUsed: smallint().notNull().default(0),
    idempotencyKey: varchar({ length: 64 }).notNull(),
    releaseReason: varchar({ length: 30 }),
    /** The `expires_at` a `hold.expiring` notice was last sent for (so it is sent once per expiry). */
    expiringNoticeFor: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('seat_holds_one_owner', sql`num_nonnulls(${t.userId}, ${t.guestSessionId}) = 1`),
    check('seat_holds_seat_count_range', sql`${t.seatCount} BETWEEN 1 AND 10`),
    check('seat_holds_extensions_range', sql`${t.extensionsUsed} BETWEEN 0 AND 5`),
    check(
      'seat_holds_release_reason_valid',
      sql`${t.releaseReason} IN ('USER', 'EXPIRED', 'REPLACED', 'PAYMENT_FAILED', 'SHOW_CANCELLED')`,
    ),
    check(
      'seat_holds_released_consistency',
      sql`(${t.status} IN ('RELEASED', 'EXPIRED')) = (${t.releasedAt} IS NOT NULL)`,
    ),
    // Safe retries of POST /holds: one hold per owner and idempotency key (docs/07 §5).
    unique('seat_holds_owner_idempotency_unique').on(t.ownerKey, t.idempotencyKey),
    // Stops one owner hoarding seats across tabs: changing seats replaces the hold instead.
    uniqueIndex('one_live_hold_per_owner_per_show')
      .on(t.showId, t.ownerKey)
      .where(sql`${t.status} IN ('ACTIVE', 'CHECKOUT')`),
    index('seat_holds_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} IN ('ACTIVE', 'CHECKOUT')`),
    index('seat_holds_user_idx').on(t.userId, t.createdAt),
  ],
);

/**
 * What a hold covers (docs/03 §6). Unlike `show_seats.hold_id`, it survives release, so it
 * serves audit and late-payment recovery. Seats dropped by "replace seats" keep their row
 * with `removed_at` set; the hold's current seats are the rows where it is NULL.
 */
export const seatHoldItems = pgTable(
  'seat_hold_items',
  {
    holdId: uuid()
      .notNull()
      .references(() => seatHolds.id, { onDelete: 'cascade' }),
    showId: uuid().notNull(),
    seatId: uuid()
      .notNull()
      .references(() => seats.id),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.holdId, t.seatId] }),
    index('seat_hold_items_show_seat_idx').on(t.showId, t.seatId),
  ],
);
