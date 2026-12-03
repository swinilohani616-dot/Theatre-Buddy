import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  allowedBookingEvents,
  BOOKING_EVENTS,
  BOOKING_STATUSES,
  isTerminalBookingStatus,
  nextBookingStatus,
  transitionBooking,
  type BookingEvent,
  type BookingStatus,
} from './booking-state-machine.js';

/** docs/07 §3.3, transcribed independently of the implementation's table. */
const ALLOWED: Array<[BookingStatus, BookingEvent, BookingStatus]> = [
  ['PENDING_PAYMENT', 'PAYMENT_FAILED', 'PENDING_PAYMENT'],
  ['PENDING_PAYMENT', 'PAYMENT_SUCCEEDED', 'CONFIRMED'],
  ['PENDING_PAYMENT', 'PAYMENT_DEADLINE_PASSED', 'EXPIRED'],
  ['PENDING_PAYMENT', 'CUSTOMER_CANCELLED_UNPAID', 'CANCELLED'],
  ['EXPIRED', 'LATE_PAYMENT_SEATS_REACQUIRED', 'CONFIRMED'],
  ['EXPIRED', 'LATE_PAYMENT_SEATS_GONE', 'REFUND_PENDING'],
  ['CONFIRMED', 'CUSTOMER_CANCELLED', 'REFUND_PENDING'],
  ['CONFIRMED', 'SHOW_CANCELLED', 'REFUND_PENDING'],
  // Phase 8B: an admin refunds a confirmed booking (docs/04 §11).
  ['CONFIRMED', 'ADMIN_REFUNDED', 'REFUND_PENDING'],
  ['REFUND_PENDING', 'REFUND_SUCCEEDED', 'REFUNDED'],
];

const allowedKey = new Set(ALLOWED.map(([from, event]) => `${from}:${event}`));
const FORBIDDEN = BOOKING_STATUSES.flatMap((from) =>
  BOOKING_EVENTS.filter((event) => !allowedKey.has(`${from}:${event}`)).map(
    (event) => [from, event] as const,
  ),
);

describe('booking state machine', () => {
  it('covers the full status × event matrix', () => {
    expect(ALLOWED.length + FORBIDDEN.length).toBe(BOOKING_STATUSES.length * BOOKING_EVENTS.length);
    expect(FORBIDDEN.length).toBe(7 * 10 - 10);
  });

  it.each(ALLOWED)('%s --%s--> %s', (from, event, to) => {
    expect(transitionBooking(from, event)).toEqual({ ok: true, from, event, to });
    expect(nextBookingStatus(from, event)).toBe(to);
  });

  it.each(FORBIDDEN)('%s rejects %s', (from, event) => {
    expect(transitionBooking(from, event)).toEqual({
      ok: false,
      from,
      event,
      error: 'INVALID_STATE_TRANSITION',
    });
    let thrown: unknown;
    try {
      nextBookingStatus(from, event);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(DomainError);
    expect((thrown as DomainError).code).toBe('INVALID_STATE_TRANSITION');
    expect((thrown as DomainError).status).toBe(409);
    expect((thrown as DomainError).meta).toEqual({ from, event });
  });

  it('a duplicate payment.succeeded on a confirmed booking is rejected (caller treats as no-op)', () => {
    expect(transitionBooking('CONFIRMED', 'PAYMENT_SUCCEEDED').ok).toBe(false);
  });

  it('lists allowed events and terminal states', () => {
    expect(allowedBookingEvents('PENDING_PAYMENT')).toEqual([
      'PAYMENT_FAILED',
      'PAYMENT_SUCCEEDED',
      'PAYMENT_DEADLINE_PASSED',
      'CUSTOMER_CANCELLED_UNPAID',
    ]);
    expect(BOOKING_STATUSES.filter(isTerminalBookingStatus)).toEqual([
      'FAILED',
      'CANCELLED',
      'REFUNDED',
    ]);
  });

  it('every non-terminal state can reach a terminal state or CONFIRMED', () => {
    for (const start of BOOKING_STATUSES) {
      const seen = new Set<BookingStatus>([start]);
      const queue: BookingStatus[] = [start];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const event of allowedBookingEvents(current)) {
          const next = nextBookingStatus(current, event);
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      expect([...seen].some((s) => isTerminalBookingStatus(s) || s === 'CONFIRMED')).toBe(true);
    }
  });
});
