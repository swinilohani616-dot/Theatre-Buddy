import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { events, seatCategories, shows, venues } from './catalog.js';
import { citext, timestamps, uuidv7Pk } from './columns.js';
import { users } from './identity.js';
import { seats } from './layouts.js';
import { seatHolds } from './reservations.js';

// Enumerations mirror packages/contracts/src/checkout.ts.
export const bookingStatus = pgEnum('booking_status', [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'EXPIRED',
  'FAILED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
]);
export const bookingSeatStatus = pgEnum('booking_seat_status', ['ACTIVE', 'RELEASED']);
export const couponDiscountType = pgEnum('coupon_discount_type', ['PERCENT', 'FLAT']);
export const couponStatus = pgEnum('coupon_status', ['ACTIVE', 'INACTIVE']);
export const couponRedemptionStatus = pgEnum('coupon_redemption_status', [
  'RESERVED',
  'REDEEMED',
  'RELEASED',
]);

/**
 * Discount codes (docs/03 §6). `discount_value` is basis points for PERCENT (1000 = 10 %) and
 * minor units for FLAT. Usage limits are enforced at checkout under `FOR UPDATE` on this row,
 * counting RESERVED and REDEEMED redemptions; `redeemed_count` counts REDEEMED only.
 */
export const coupons = pgTable(
  'coupons',
  {
    id: uuidv7Pk(),
    code: citext().notNull().unique(),
    description: varchar({ length: 200 }),
    discountType: couponDiscountType().notNull(),
    discountValue: bigint({ mode: 'number' }).notNull(),
    maxDiscountMinor: bigint({ mode: 'number' }),
    minOrderMinor: bigint({ mode: 'number' }),
    validFrom: timestamp({ withTimezone: true }),
    validUntil: timestamp({ withTimezone: true }),
    usageLimitTotal: integer(),
    usageLimitPerUser: integer(),
    venueId: uuid().references(() => venues.id),
    eventId: uuid().references(() => events.id),
    redeemedCount: integer().notNull().default(0),
    status: couponStatus().notNull().default('ACTIVE'),
    ...timestamps,
  },
  (t) => [
    check('coupons_valid_window', sql`${t.validUntil} > ${t.validFrom}`),
    check(
      'coupons_discount_value_range',
      sql`(${t.discountType} = 'PERCENT' AND ${t.discountValue} BETWEEN 1 AND 10000)
          OR (${t.discountType} = 'FLAT' AND ${t.discountValue} > 0)`,
    ),
    check('coupons_max_discount_positive', sql`${t.maxDiscountMinor} > 0`),
    check('coupons_min_order_non_negative', sql`${t.minOrderMinor} >= 0`),
    check('coupons_usage_limit_total_positive', sql`${t.usageLimitTotal} > 0`),
    check('coupons_usage_limit_per_user_positive', sql`${t.usageLimitPerUser} > 0`),
    check('coupons_redeemed_count_non_negative', sql`${t.redeemedCount} >= 0`),
  ],
);

/**
 * A customer's booking (docs/03 §6): created PENDING_PAYMENT at checkout from a hold, then
 * moved by the state machine in `modules/bookings/domain/booking-state-machine.ts`.
 * Guest checkout is off (D3), so `user_id` is required.
 */
export const bookings = pgTable(
  'bookings',
  {
    id: uuidv7Pk(),
    bookingRef: varchar({ length: 12 }).notNull().unique(),
    showId: uuid()
      .notNull()
      .references(() => shows.id),
    holdId: uuid()
      .notNull()
      .unique()
      .references(() => seatHolds.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    contactEmail: citext().notNull(),
    contactPhone: varchar({ length: 20 }),
    status: bookingStatus().notNull().default('PENDING_PAYMENT'),
    subtotalMinor: bigint({ mode: 'number' }).notNull(),
    discountMinor: bigint({ mode: 'number' }).notNull(),
    feeMinor: bigint({ mode: 'number' }).notNull(),
    taxMinor: bigint({ mode: 'number' }).notNull(),
    totalMinor: bigint({ mode: 'number' }).notNull(),
    currency: char({ length: 3 }).notNull(),
    couponId: uuid().references(() => coupons.id),
    paymentDeadline: timestamp({ withTimezone: true }).notNull(),
    confirmedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    expiredAt: timestamp({ withTimezone: true }),
    version: integer().notNull().default(1),
    ...timestamps,
  },
  (t) => [
    check(
      'bookings_amounts_non_negative',
      sql`${t.subtotalMinor} >= 0 AND ${t.discountMinor} >= 0 AND ${t.feeMinor} >= 0
          AND ${t.taxMinor} >= 0 AND ${t.totalMinor} >= 0`,
    ),
    check(
      'bookings_total_identity',
      sql`${t.totalMinor} = ${t.subtotalMinor} - ${t.discountMinor} + ${t.feeMinor} + ${t.taxMinor}`,
    ),
    check('bookings_discount_le_subtotal', sql`${t.discountMinor} <= ${t.subtotalMinor}`),
    check('bookings_currency_format', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('bookings_ref_format', sql`${t.bookingRef} ~ '^[0-9A-HJKMNP-TV-Z]{6,12}$'`),
    check(
      'bookings_confirmed_at_set',
      sql`${t.status} NOT IN ('CONFIRMED') OR ${t.confirmedAt} IS NOT NULL`,
    ),
    index('bookings_user_created_idx').on(t.userId, t.createdAt.desc(), t.id.desc()),
    index('bookings_show_status_idx').on(t.showId, t.status),
    index('bookings_pending_deadline_idx')
      .on(t.paymentDeadline)
      .where(sql`${t.status} = 'PENDING_PAYMENT'`),
  ],
);

/**
 * The seats of a booking with a price snapshot (docs/03 §6). The partial unique index is the
 * last line of defence: a seat belongs to at most one live booking per show, even if every
 * application check were bypassed.
 */
export const bookingSeats = pgTable(
  'booking_seats',
  {
    id: uuidv7Pk(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    showId: uuid().notNull(),
    seatId: uuid()
      .notNull()
      .references(() => seats.id),
    categoryId: uuid()
      .notNull()
      .references(() => seatCategories.id),
    seatLabel: varchar({ length: 12 }).notNull(),
    categoryName: varchar({ length: 60 }).notNull(),
    priceMinor: bigint({ mode: 'number' }).notNull(),
    /** This seat's share of the booking discount (for per-seat refunds). */
    discountMinor: bigint({ mode: 'number' }).notNull().default(0),
    status: bookingSeatStatus().notNull().default('ACTIVE'),
    ...timestamps,
  },
  (t) => [
    check(
      'booking_seats_amounts_valid',
      sql`${t.priceMinor} >= 0 AND ${t.discountMinor} BETWEEN 0 AND ${t.priceMinor}`,
    ),
    uniqueIndex('booking_seats_one_active')
      .on(t.showId, t.seatId)
      .where(sql`${t.status} = 'ACTIVE'`),
    index('booking_seats_booking_idx').on(t.bookingId),
  ],
);

/** One per booking that used a coupon (docs/03 §6). */
export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: uuidv7Pk(),
    couponId: uuid()
      .notNull()
      .references(() => coupons.id),
    bookingId: uuid()
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    ownerKey: text().notNull(),
    status: couponRedemptionStatus().notNull().default('RESERVED'),
    ...timestamps,
  },
  (t) => [index('coupon_redemptions_coupon_owner_idx').on(t.couponId, t.ownerKey)],
);
