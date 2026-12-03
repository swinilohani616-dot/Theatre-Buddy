import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { shows } from './catalog.js';
import { users } from './identity.js';
import { showSeats } from './layouts.js';

// Phase 8B: admin operations (seat blocking, show cancellation) and the FAKE provider's state.

/** Mirrors SEAT_BLOCK_REASONS in packages/contracts/src/admin-operations.ts. */
export const seatBlockReason = pgEnum('seat_block_reason', ['HOUSE_SEAT', 'BROKEN', 'OTHER']);
export const showCancellationStatus = pgEnum('show_cancellation_status', ['IN_PROGRESS', 'DONE']);

/**
 * Why a seat of a show is BLOCKED, and by whom. A row exists only while the seat's
 * `show_seats.status` is BLOCKED (checked by the invariant checker); both are changed in the
 * same transaction by the reservations facade (`blockSeats`, `unblockSeats`). Seats blocked
 * by data fixes or before Phase 8B may have no row (no reason recorded).
 */
export const showSeatBlocks = pgTable(
  'show_seat_blocks',
  {
    showId: uuid().notNull(),
    seatId: uuid().notNull(),
    reason: seatBlockReason().notNull(),
    note: varchar({ length: 200 }),
    blockedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    blockedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.showId, t.seatId] }),
    foreignKey({
      name: 'show_seat_blocks_show_seat_fk',
      columns: [t.showId, t.seatId],
      foreignColumns: [showSeats.showId, showSeats.seatId],
    }).onDelete('cascade'),
  ],
);

/**
 * A show cancellation and its mass refund (docs/04 §11). Inserted in the transaction that
 * cancels the show; the worker then releases the show's holds and refunds its confirmed
 * bookings in small batches, each booking in its own transaction, until nothing is left.
 */
export const showCancellations = pgTable(
  'show_cancellations',
  {
    showId: uuid()
      .primaryKey()
      .references(() => shows.id, { onDelete: 'cascade' }),
    reason: varchar({ length: 300 }).notNull(),
    notifyCustomers: boolean().notNull(),
    requestedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    status: showCancellationStatus().notNull().default('IN_PROGRESS'),
    bookingsProcessed: integer().notNull().default(0),
    holdsReleased: integer().notNull().default(0),
    lastError: text(),
    requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastRunAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check(
      'show_cancellations_completed_consistency',
      sql`(${t.status} = 'DONE') = (${t.completedAt} IS NOT NULL)`,
    ),
    index('show_cancellations_in_progress_idx')
      .on(t.requestedAt)
      .where(sql`${t.status} = 'IN_PROGRESS'`),
  ],
);

/**
 * The FAKE payment provider's own records (development and test only), shared by the API and
 * the worker like a real provider's. `data` is the provider's state as JSON.
 */
export const fakeProviderPayments = pgTable('fake_provider_payments', {
  providerPaymentId: text().primaryKey(),
  idempotencyKey: text().notNull().unique(),
  data: jsonb().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const fakeProviderRefunds = pgTable(
  'fake_provider_refunds',
  {
    providerRefundId: text().primaryKey(),
    idempotencyKey: text().notNull().unique(),
    providerPaymentId: text()
      .notNull()
      .references(() => fakeProviderPayments.providerPaymentId, { onDelete: 'cascade' }),
    data: jsonb().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('fake_provider_refunds_payment_idx').on(t.providerPaymentId)],
);

/** Event and refund numbers of the FAKE provider, unique across processes. */
export const fakeProviderEventSeq = pgSequence('fake_provider_event_seq');
export const fakeProviderRefundSeq = pgSequence('fake_provider_refund_seq');
