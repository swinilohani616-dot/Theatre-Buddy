import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { bookingSeats, bookings } from './bookings.js';
import { uuidv7Pk } from './columns.js';
import { users } from './identity.js';

export const ticketStatus = pgEnum('ticket_status', ['VALID', 'VOID', 'USED']);
export const ticketScanResult = pgEnum('ticket_scan_result', [
  'ACCEPTED',
  'ALREADY_USED',
  'VOID',
  'WRONG_SHOW',
  'BAD_SIGNATURE',
]);

/**
 * One ticket per booked seat (docs/03 §8), issued in the confirmation transaction. The QR
 * token is not stored: Ed25519 signatures are deterministic, so `TicketSigner.sign()` over
 * (id, show, seat, booking ref, issued_at) recreates the same token whenever it is needed.
 */
export const tickets = pgTable(
  'tickets',
  {
    id: uuidv7Pk(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    bookingSeatId: uuid()
      .notNull()
      .unique()
      .references(() => bookingSeats.id, { onDelete: 'cascade' }),
    showId: uuid().notNull(),
    /** Short human-readable code for support and manual entry at the door. */
    ticketCode: varchar({ length: 16 }).notNull().unique(),
    /** Key id of the signing key current when the ticket was issued. */
    signingKeyId: varchar({ length: 16 }).notNull(),
    status: ticketStatus().notNull().default('VALID'),
    issuedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    usedAt: timestamp({ withTimezone: true }),
    voidedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('tickets_used_at_set', sql`(${t.status} = 'USED') = (${t.usedAt} IS NOT NULL)`),
    index('tickets_booking_idx').on(t.bookingId),
  ],
);

/** Every scan attempt at the door, including rejected ones (docs/03 §8). */
export const ticketScans = pgTable(
  'ticket_scans',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** NULL when the token could not be verified (BAD_SIGNATURE). */
    ticketId: uuid().references(() => tickets.id, { onDelete: 'cascade' }),
    showId: uuid().notNull(),
    scannedBy: uuid()
      .notNull()
      .references(() => users.id),
    deviceId: varchar({ length: 64 }).notNull(),
    result: ticketScanResult().notNull(),
    scannedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ticket_scans_ticket_idx').on(t.ticketId)],
);

export const notificationStatus = pgEnum('notification_status', [
  'PENDING',
  'SENDING',
  'SENT',
  'FAILED',
]);

/**
 * Transactional email log and queue (docs/03 §8). A row is inserted (status PENDING) in the
 * confirmation transaction; UNIQUE (booking_id, template) makes that enqueue happen once per
 * booking, so the confirmation email is sent once even if the confirmation is replayed.
 */
export const notificationLog = pgTable(
  'notification_log',
  {
    id: uuidv7Pk(),
    channel: varchar({ length: 10 }).notNull().default('EMAIL'),
    template: varchar({ length: 40 }).notNull(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    /** SHA-256 of the recipient address: the log never stores who was emailed in clear. */
    recipientHash: varchar({ length: 64 }),
    status: notificationStatus().notNull().default('PENDING'),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp({ withTimezone: true }),
    providerMessageId: text(),
    lastError: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('notification_log_booking_template_unique').on(t.bookingId, t.template),
    check('notification_log_channel_valid', sql`${t.channel} IN ('EMAIL', 'SMS')`),
    index('notification_log_pending_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('PENDING', 'SENDING')`),
  ],
);
