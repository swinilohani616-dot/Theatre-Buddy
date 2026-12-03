import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { bookings } from './bookings.js';
import { timestamps, uuidv7Pk } from './columns.js';

// Enumerations mirror packages/contracts/src/checkout.ts and the provider interface.
export const paymentProvider = pgEnum('payment_provider', ['STRIPE', 'RAZORPAY', 'FAKE']);
export const paymentStatus = pgEnum('payment_status', [
  'CREATED',
  'REQUIRES_ACTION',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
]);
export const refundReason = pgEnum('refund_reason', [
  'CUSTOMER_CANCEL',
  'SHOW_CANCELLED',
  'LATE_PAYMENT_NO_SEATS',
  'DUPLICATE_PAYMENT',
  'ADMIN',
]);
/** PENDING: recorded, not yet accepted by the provider; SUBMITTED: accepted, not settled. */
export const refundStatus = pgEnum('refund_status', [
  'PENDING',
  'SUBMITTED',
  'SUCCEEDED',
  'FAILED',
]);

/**
 * One row per payment attempt (docs/03 §7). Only provider ids, amounts and statuses are
 * stored: never card details. Several SUCCEEDED rows for one booking are a duplicate charge,
 * which is detected and refunded rather than prevented (the money really moved).
 */
export const payments = pgTable(
  'payments',
  {
    id: uuidv7Pk(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id),
    provider: paymentProvider().notNull(),
    providerPaymentId: text(),
    amountMinor: bigint({ mode: 'number' }).notNull(),
    currency: char({ length: 3 }).notNull(),
    status: paymentStatus().notNull().default('CREATED'),
    /** Derived from the booking and the client's Idempotency-Key; also sent to the provider. */
    idempotencyKey: varchar({ length: 64 }).notNull().unique(),
    failureCode: text(),
    failureMessage: text(),
    /** Provider time of the last status applied: older events never overwrite newer ones. */
    statusAt: timestamp({ withTimezone: true }),
    succeededAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('payments_provider_payment_unique').on(t.provider, t.providerPaymentId),
    check('payments_amount_positive', sql`${t.amountMinor} > 0`),
    check('payments_currency_format', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    index('payments_booking_idx').on(t.bookingId, t.createdAt),
    index('payments_open_idx')
      .on(t.createdAt)
      .where(sql`${t.status} IN ('CREATED', 'REQUIRES_ACTION', 'PROCESSING')`),
  ],
);

/**
 * Durable webhook inbox (docs/03 §7, docs/07 §7.2). The unique (provider, event id) is what
 * makes duplicate deliveries harmless. The worker processes rows with a lease
 * (`locked_until`) and retries with backoff (`next_attempt_at`).
 */
export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: uuidv7Pk(),
    provider: paymentProvider().notNull(),
    providerEventId: text().notNull(),
    eventType: varchar({ length: 40 }).notNull(),
    providerEventType: text().notNull(),
    /** The verified provider payload, as received. */
    payload: jsonb().notNull(),
    /** Our provider-agnostic reading of it (ProviderEvent without the payload). */
    event: jsonb().notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp({ withTimezone: true }),
    processingError: text(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('payment_webhook_events_provider_event_unique').on(t.provider, t.providerEventId),
    index('payment_webhook_events_pending_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.processedAt} IS NULL`),
  ],
);

/** Refunds (docs/03 §7). `idempotency_key` is sent to the provider, so retries never refund twice. */
export const refunds = pgTable(
  'refunds',
  {
    id: uuidv7Pk(),
    paymentId: uuid()
      .notNull()
      .references(() => payments.id),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id),
    amountMinor: bigint({ mode: 'number' }).notNull(),
    currency: char({ length: 3 }).notNull(),
    reason: refundReason().notNull(),
    providerRefundId: text().unique(),
    idempotencyKey: varchar({ length: 64 }).notNull().unique(),
    status: refundStatus().notNull().default('PENDING'),
    failureMessage: text(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    succeededAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check('refunds_amount_positive', sql`${t.amountMinor} > 0`),
    index('refunds_booking_idx').on(t.bookingId),
    index('refunds_payment_idx').on(t.paymentId),
    index('refunds_open_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('PENDING', 'SUBMITTED')`),
  ],
);
