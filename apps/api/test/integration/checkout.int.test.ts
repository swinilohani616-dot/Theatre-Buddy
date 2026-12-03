import type { INestApplication } from '@nestjs/common';
import {
  bookingDetailSchema,
  createBookingResponseSchema,
  myBookingsResponseSchema,
  paymentIntentResponseSchema,
  paymentStatusResponseSchema,
  quoteResponseSchema,
  ticketListResponseSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sendQueuedConfirmationEmails } from '../../src/modules/notifications/application/confirmation-email.job.js';
import { bootApp } from '../helpers/app.js';
import {
  checkoutApi,
  createCoupon,
  RecordingEmailSender,
  setVenuePricing,
  settleWebhooks,
  ticketSigner,
  checkoutDeps,
} from '../helpers/checkout.js';
import {
  createCustomers,
  createOnSaleShow,
  bookSeatsDirectly,
  holdsApi,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let customer: { id: string; token: string };
let holds: ReturnType<typeof holdsApi>;
let checkout: ReturnType<typeof checkoutApi>;

const seatStates = async (labels: string[]) =>
  (
    await sql.query<{ label: string; status: string; booking_id: string | null }>(
      `SELECT st.display_label AS label, ss.status::text AS status, ss.booking_id
       FROM show_seats ss JOIN seats st ON st.id = ss.seat_id
       WHERE ss.show_id = $1 AND st.display_label = ANY($2) ORDER BY st.display_label`,
      [show.showId, labels],
    )
  ).rows;

/** Holds seats and checks out at the quoted total. */
async function bookSeats(labels: string[], couponCode?: string) {
  const hold = await holds.create(show.showId, labels.map(show.seat)).expect(201);
  const quote = quoteResponseSchema.parse(
    (await checkout.quote(hold.body.holdId, couponCode).expect(200)).body,
  );
  const created = await checkout
    .create({
      holdId: hold.body.holdId,
      quotedTotalMinor: quote.total.amountMinor,
      ...(couponCode && { couponCode }),
    })
    .expect(201);
  return {
    holdId: hold.body.holdId as string,
    quote,
    booking: createBookingResponseSchema.parse(created.body),
  };
}

async function payWithFake(bookingId: string, outcome: 'SUCCEED' | 'DECLINE' = 'SUCCEED') {
  const intent = paymentIntentResponseSchema.parse(
    (await checkout.pay(bookingId).expect(201)).body,
  );
  await checkout.fakeComplete(intent.paymentId, outcome).expect(200);
  await settleWebhooks(app);
  return intent;
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  customer = (await createCustomers(app, db.url, 1))[0]!;
  holds = holdsApi(app, customer.token);
  checkout = checkoutApi(app, customer.token);
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  await setVenuePricing(sql, show.venueId, { taxRateBps: 0, feeMinor: 0 });
});

describe('quote and checkout', () => {
  it('prices a hold on the server, with tax on subtotal − discount + fee', async () => {
    await setVenuePricing(sql, show.venueId, { taxRateBps: 1800, feeMinor: 5000 });
    await createCoupon(sql, { code: 'TENOFF', type: 'PERCENT', value: 1000 });
    const hold = await holds.create(show.showId, [show.seat('A1'), show.seat('A2')]).expect(201);
    const quote = quoteResponseSchema.parse(
      (await checkout.quote(hold.body.holdId, 'tenoff').expect(200)).body,
    );
    // 2 × 20,000 = 40,000; −10 % = 36,000; + fee 5,000 = 41,000; tax 18 % = 7,380.
    expect(quote.subtotal.amountMinor).toBe(40000);
    expect(quote.discount.amountMinor).toBe(4000);
    expect(quote.fees.amountMinor).toBe(5000);
    expect(quote.tax.amountMinor).toBe(7380);
    expect(quote.total.amountMinor).toBe(48380);
    expect(quote.coupon).toEqual({ code: 'TENOFF', applied: true });
    expect(quote.lines.map((l) => l.label)).toEqual(['A1', 'A2']);

    const unknown = quoteResponseSchema.parse(
      (await checkout.quote(hold.body.holdId, 'NOPE99').expect(200)).body,
    );
    expect(unknown.coupon).toEqual({ code: 'NOPE99', applied: false, reason: 'NOT_FOUND' });
    await holds.release(hold.body.holdId).expect(204);
  });

  it('answers PRICE_CHANGED with the new quote when the total differs', async () => {
    const hold = await holds.create(show.showId, [show.seat('A3')]).expect(201);
    const res = await checkout
      .create({ holdId: hold.body.holdId, quotedTotalMinor: 1 })
      .expect(409);
    expect(res.body.code).toBe('PRICE_CHANGED');
    expect(quoteResponseSchema.parse(res.body.meta.quote).total.amountMinor).toBe(20000);
    // Nothing was created; the hold is still ACTIVE and can check out at the right price.
    const ok = await checkout
      .create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 })
      .expect(201);
    expect(ok.body.status).toBe('PENDING_PAYMENT');
    await checkout.cancel(ok.body.bookingId).expect(200);
  });

  it('rejects an invalid coupon at checkout with COUPON_INVALID', async () => {
    const hold = await holds.create(show.showId, [show.seat('A4')]).expect(201);
    const res = await checkout
      .create({ holdId: hold.body.holdId, quotedTotalMinor: 20000, couponCode: 'MISSING1' })
      .expect(422);
    expect(res.body.code).toBe('COUPON_INVALID');
    expect(res.body.meta.reason).toBe('NOT_FOUND');
    await holds.release(hold.body.holdId).expect(204);
  });

  it('requires an Idempotency-Key and replays the same booking for a repeated key', async () => {
    const hold = await holds.create(show.showId, [show.seat('B1')]).expect(201);
    const missing = await checkoutApi(app, customer.token)
      .create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 }, '')
      .expect(400);
    expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const key = 'checkout-key-0001';
    const first = await checkout.create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 }, key);
    const again = await checkout.create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 }, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.bookingId).toBe(first.body.bookingId);
    // A new key for the same hold: the hold is already a booking.
    const other = await checkout.create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('INVALID_STATE_TRANSITION');
    expect(other.body.meta.bookingId).toBe(first.body.bookingId);
    await checkout.cancel(first.body.bookingId).expect(200);
  });

  it("hides other customers' holds and bookings", async () => {
    const [other] = await createCustomers(app, db.url, 1);
    const hold = await holds.create(show.showId, [show.seat('B2')]).expect(201);
    const theirs = checkoutApi(app, other!.token);
    expect((await theirs.quote(hold.body.holdId)).status).toBe(404);
    const { booking } = {
      booking: (await checkout.create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 })).body,
    };
    expect((await theirs.get(booking.bookingId)).status).toBe(404);
    expect((await theirs.pay(booking.bookingId)).status).toBe(404);
    expect((await theirs.tickets(booking.bookingId)).status).toBe(404);
    expect((await theirs.cancel(booking.bookingId)).status).toBe(404);
    await checkout.cancel(booking.bookingId).expect(200);
  });
});

describe('happy path: hold → booking → FAKE payment webhook → CONFIRMED', () => {
  it('confirms, books the seats, issues tickets and queues one email', async () => {
    const { holdId, booking } = await bookSeats(['C1', 'C2']);
    expect(booking.status).toBe('PENDING_PAYMENT');
    const hold = await holds.get(holdId).expect(200);
    expect(hold.body.status).toBe('CHECKOUT');

    const intent = await payWithFake(booking.bookingId);
    expect(intent.provider).toBe('FAKE');
    expect(intent.clientAction.type).toBe('SDK_CHECKOUT');

    const detail = bookingDetailSchema.parse(
      (await checkout.get(booking.bookingId).expect(200)).body,
    );
    expect(detail.status).toBe('CONFIRMED');
    expect(detail.payment).toEqual({ status: 'SUCCEEDED', provider: 'FAKE' });
    expect(detail.tickets.map((t) => t.seatLabel)).toEqual(['C1', 'C2']);
    expect(detail.cancellation.allowed).toBe(true);
    expect(await seatStates(['C1', 'C2'])).toEqual([
      { label: 'C1', status: 'BOOKED', booking_id: booking.bookingId },
      { label: 'C2', status: 'BOOKED', booking_id: booking.bookingId },
    ]);
    expect((await holds.get(holdId).expect(200)).body.status).toBe('CONVERTED');

    const status = paymentStatusResponseSchema.parse(
      (await checkout.latest(booking.bookingId).expect(200)).body,
    );
    expect(status).toMatchObject({ status: 'SUCCEEDED', bookingStatus: 'CONFIRMED' });

    // Tickets: signed tokens that verify with the API's key, and an owner-only QR image.
    const tickets = ticketListResponseSchema.parse(
      (await checkout.tickets(booking.bookingId).expect(200)).body,
    );
    expect(tickets.tickets).toHaveLength(2);
    const verification = ticketSigner(app).verify(tickets.tickets[0]!.qr, { showId: show.showId });
    expect(verification.result).toBe('VALID');
    const svg = await checkout.qr(tickets.tickets[0]!.ticketId).expect(200);
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(String(svg.body ?? svg.text)).toContain('<svg');

    // Exactly one email queued, sent once by the job, never again.
    const queued = await sql.query(
      `SELECT status::text AS status FROM notification_log WHERE booking_id = $1`,
      [booking.bookingId],
    );
    expect(queued.rows).toEqual([{ status: 'PENDING' }]);
    const sender = new RecordingEmailSender();
    const deps = {
      pool: checkoutDeps(app).pool,
      sender,
      signer: ticketSigner(app),
      webBaseUrl: 'http://localhost:5173',
    };
    expect((await sendQueuedConfirmationEmails(deps)).sent).toBe(1);
    expect((await sendQueuedConfirmationEmails(deps)).sent).toBe(0);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]!.subject).toMatch(/^Booked: Film/);
    expect(sender.sent[0]!.attachments).toHaveLength(2);

    const outbox = await sql.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events WHERE aggregate_id = $1 ORDER BY id`,
      [booking.bookingId],
    );
    expect(outbox.rows.map((r) => r.event_type)).toEqual(['booking.created', 'booking.confirmed']);
  });

  it('lets a declined card retry with a new attempt before the deadline', async () => {
    const { booking } = await bookSeats(['C3']);
    await payWithFake(booking.bookingId, 'DECLINE');
    const failed = paymentStatusResponseSchema.parse(
      (await checkout.latest(booking.bookingId).expect(200)).body,
    );
    expect(failed).toMatchObject({ status: 'FAILED', bookingStatus: 'PENDING_PAYMENT' });
    expect(failed.failureMessage).toBe('Your card was declined.');
    await payWithFake(booking.bookingId, 'SUCCEED');
    expect((await checkout.get(booking.bookingId).expect(200)).body.status).toBe('CONFIRMED');
    // Paying again is refused.
    expect((await checkout.pay(booking.bookingId).expect(409)).body.code).toBe(
      'INVALID_STATE_TRANSITION',
    );
  });

  it('confirms a zero-total booking without any payment provider', async () => {
    await createCoupon(sql, { code: 'FREESHOW', type: 'PERCENT', value: 10000 });
    const { booking, quote } = await bookSeats(['C4'], 'FREESHOW');
    expect(quote.total.amountMinor).toBe(0);
    expect(booking.status).toBe('CONFIRMED');
    const detail = bookingDetailSchema.parse(
      (await checkout.get(booking.bookingId).expect(200)).body,
    );
    expect(detail.payment).toBeNull();
    expect(detail.tickets).toHaveLength(1);
    expect(await seatStates(['C4'])).toEqual([
      { label: 'C4', status: 'BOOKED', booking_id: booking.bookingId },
    ]);
    expect((await checkout.pay(booking.bookingId).expect(409)).body.code).toBe(
      'INVALID_STATE_TRANSITION',
    );
    const coupon = await sql.query(`SELECT redeemed_count FROM coupons WHERE code = 'FREESHOW'`);
    expect(coupon.rows[0]).toEqual({ redeemed_count: 1 });
  });
});

describe('cancellation policy', () => {
  it('cancels an unpaid booking and releases the seats', async () => {
    const { booking } = await bookSeats(['D1']);
    const res = await checkout.cancel(booking.bookingId).expect(200);
    expect(res.body).toEqual({ status: 'CANCELLED', refund: null });
    expect(await seatStates(['D1'])).toEqual([
      { label: 'D1', status: 'AVAILABLE', booking_id: null },
    ]);
  });

  it('refunds a confirmed booking inside the window, voids its tickets and frees the seats', async () => {
    const { booking } = await bookSeats(['D2']);
    await payWithFake(booking.bookingId);
    const res = await checkout.cancel(booking.bookingId).expect(202);
    expect(res.body).toEqual({
      status: 'REFUND_PENDING',
      refund: { amountMinor: 20000, currency: 'INR' },
    });
    // The FAKE provider settles the refund at once; its refund.succeeded webhook is a no-op.
    await settleWebhooks(app);
    const detail = bookingDetailSchema.parse(
      (await checkout.get(booking.bookingId).expect(200)).body,
    );
    expect(detail.status).toBe('REFUNDED');
    expect(detail.payment?.status).toBe('REFUNDED');
    expect(detail.tickets.every((t) => t.status === 'VOID')).toBe(true);
    expect(await seatStates(['D2'])).toEqual([
      { label: 'D2', status: 'AVAILABLE', booking_id: null },
    ]);
  });

  it('refuses to cancel inside the 2-hour window before the show', async () => {
    const { booking } = await bookSeats(['D3']);
    await payWithFake(booking.bookingId);
    // Move the show to start in one hour (the cut-off is two hours before).
    await sql.query(
      `UPDATE shows SET starts_at = now() + interval '1 hour', ends_at = now() + interval '3 hours'
       WHERE id = $1`,
      [show.showId],
    );
    try {
      const detail = bookingDetailSchema.parse(
        (await checkout.get(booking.bookingId).expect(200)).body,
      );
      expect(detail.cancellation).toMatchObject({ allowed: false, blockedReason: 'WINDOW_CLOSED' });
      const res = await checkout.cancel(booking.bookingId).expect(409);
      expect(res.body.code).toBe('CANCELLATION_WINDOW_CLOSED');
      expect((await checkout.get(booking.bookingId)).body.status).toBe('CONFIRMED');
    } finally {
      await sql.query(
        `UPDATE shows SET starts_at = now() + interval '3 days',
                ends_at = now() + interval '3 days 2 hours' WHERE id = $1`,
        [show.showId],
      );
    }
  });
});

describe('booking history', () => {
  it('lists the customer’s bookings newest first with cursor paging', async () => {
    const page1 = myBookingsResponseSchema.parse(
      (await checkout.mine('?limit=2').expect(200)).body,
    );
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = myBookingsResponseSchema.parse(
      (await checkout.mine(`?limit=2&cursor=${page1.nextCursor}`).expect(200)).body,
    );
    const all = myBookingsResponseSchema.parse((await checkout.mine('?limit=50').expect(200)).body);
    expect([...page1.items, ...page2.items].map((b) => b.bookingId)).toEqual(
      all.items.slice(0, 4).map((b) => b.bookingId),
    );
    const created = all.items.map((b) => b.createdAt);
    expect([...created].sort().reverse()).toEqual(created);
    expect((await checkout.mine('?cursor=bad').expect(400)).body.code).toBe('VALIDATION_FAILED');
    const [stranger] = await createCustomers(app, db.url, 1);
    const empty = await checkoutApi(app, stranger!.token).mine().expect(200);
    expect(empty.body).toEqual({ items: [], nextCursor: null });
  });

  it('leaves the reservation engine consistent', async () => {
    const { rows } = await sql.query('SELECT * FROM reservation_invariant_violations()');
    expect(rows).toEqual([]);
  });
});

describe('database guard', () => {
  it('rejects a second live booking of one seat even if application checks were bypassed', async () => {
    const first = await bookSeatsDirectly(sql, show.showId, [show.seat('D16')]);
    await expect(bookSeatsDirectly(sql, show.showId, [show.seat('D16')])).rejects.toMatchObject({
      code: '23505',
      constraint: 'booking_seats_one_active',
    });
    expect(await seatStates(['D16'])).toEqual([
      { label: 'D16', status: 'BOOKED', booking_id: first },
    ]);
  });
});
