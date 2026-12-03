import type { INestApplication } from '@nestjs/common';
import {
  bookingDetailSchema,
  paymentIntentResponseSchema,
  quoteResponseSchema,
  type BookingDetail,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recordPaymentStatus } from '../../src/modules/payments/application/record-payment-status.js';
import {
  expireOverdueBookings,
  reconcileOpenPayments,
} from '../../src/modules/payments/application/reconciliation.js';
import { drainWebhookInbox } from '../../src/modules/payments/application/webhooks.js';
import { bootApp } from '../helpers/app.js';
import {
  checkoutApi,
  checkoutDeps,
  createCoupon,
  fakeProvider,
  lapseBooking,
  loopback,
  postWebhook,
  settleWebhooks,
} from '../helpers/checkout.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;

interface Customer {
  id: string;
  holds: ReturnType<typeof holdsApi>;
  checkout: ReturnType<typeof checkoutApi>;
}

async function newCustomer(): Promise<Customer> {
  const [c] = await createCustomers(app, db.url, 1);
  return { id: c!.id, holds: holdsApi(app, c!.token), checkout: checkoutApi(app, c!.token) };
}

/** Holds the seats and creates a PENDING_PAYMENT booking plus one FAKE payment attempt. */
async function bookAndStartPayment(customer: Customer, labels: string[]) {
  const hold = await customer.holds.create(show.showId, labels.map(show.seat)).expect(201);
  const quote = quoteResponseSchema.parse(
    (await customer.checkout.quote(hold.body.holdId).expect(200)).body,
  );
  const booking = await customer.checkout
    .create({ holdId: hold.body.holdId, quotedTotalMinor: quote.total.amountMinor })
    .expect(201);
  const intent = paymentIntentResponseSchema.parse(
    (await customer.checkout.pay(booking.body.bookingId).expect(201)).body,
  );
  return {
    bookingId: booking.body.bookingId as string,
    holdId: hold.body.holdId as string,
    intent,
  };
}

const detail = async (customer: Customer, bookingId: string): Promise<BookingDetail> =>
  bookingDetailSchema.parse((await customer.checkout.get(bookingId).expect(200)).body);

const providerId = (paymentId: string) =>
  sql
    .query<{ id: string }>(`SELECT provider_payment_id AS id FROM payments WHERE id = $1`, [
      paymentId,
    ])
    .then((r) => r.rows[0]!.id);

const count = (query: string, params: unknown[]) =>
  sql.query<{ n: number }>(query, params).then((r) => r.rows[0]!.n);

const seatStatus = (label: string) =>
  sql
    .query<{ status: string; booking_id: string | null }>(
      `SELECT status::text AS status, booking_id FROM show_seats WHERE show_id = $1 AND seat_id = $2`,
      [show.showId, show.seat(label)],
    )
    .then((r) => r.rows[0]!);

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
});

afterAll(async () => {
  loopback(app)?.resume();
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  // Most tests deliver webhooks themselves (duplicates, reordering, dropped events).
  loopback(app).pause();
  fakeProvider(app).takeDeliveries();
  await drainWebhookInbox(checkoutDeps(app));
});

describe('webhook endpoint', () => {
  it('rejects bad signatures with 400 and unknown providers with 404', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['A1']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'DECLINE');
    const [delivery] = fakeProvider(app).takeDeliveries();
    const tampered = {
      ...delivery!,
      rawBody: Buffer.from(delivery!.rawBody.toString().replace('FAILED', 'SUCCEEDED')),
    };
    const bad = await postWebhook(app, tampered).expect(400);
    expect(bad.body.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    const unsigned = await postWebhook(app, { ...delivery!, headers: {} }).expect(400);
    expect(unsigned.body.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    await request(app.getHttpServer())
      .post('/api/v1/payments/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .send('{}')
      .expect(404);
    expect(await count(`SELECT count(*)::int AS n FROM payment_webhook_events`, [])).toBe(0);
    const ok = await postWebhook(app, delivery!).expect(200);
    expect(ok.body).toEqual({ received: true, duplicate: false });
    await drainWebhookInbox(checkoutDeps(app));
    expect((await detail(customer, bookingId)).payment?.status).toBe('FAILED');
    await customer.checkout.cancel(bookingId).expect(200);
  });
});

describe('duplicate and out-of-order delivery', () => {
  it('stores a webhook delivered 10 times concurrently once and confirms once', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['A2', 'A3']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    const [delivery] = fakeProvider(app).takeDeliveries();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => postWebhook(app, fakeProvider(app).redeliver(delivery!))),
    );
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(responses.filter((r) => r.body.duplicate === false)).toHaveLength(1);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM payment_webhook_events WHERE provider_event_id = $1`,
        [delivery!.eventId],
      ),
    ).toBe(1);

    // The same success observed 10 times at once (e.g. return check, reconciliation and the
    // webhook racing): the payment row lock serialises them and only one confirms.
    const deps = checkoutDeps(app);
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        recordPaymentStatus(deps, {
          provider: 'FAKE',
          paymentId: intent.paymentId,
          status: 'SUCCEEDED',
          amountMinor: intent.amount.amountMinor,
          currency: 'INR',
          at: new Date(),
        }),
      ),
    );
    expect(outcomes.filter((o) => o.outcome === 'CONFIRMED')).toHaveLength(1);
    expect(outcomes.filter((o) => o.outcome === 'IGNORED')).toHaveLength(9);
    await drainWebhookInbox(deps);

    expect((await detail(customer, bookingId)).status).toBe('CONFIRMED');
    expect(
      await count(`SELECT count(*)::int AS n FROM tickets WHERE booking_id = $1`, [bookingId]),
    ).toBe(2);
    expect(
      await count(`SELECT count(*)::int AS n FROM notification_log WHERE booking_id = $1`, [
        bookingId,
      ]),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'booking.confirmed'`,
        [bookingId],
      ),
    ).toBe(1);
  });

  it('applies events in effect order, whatever order they arrive in', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['A4']);
    const fake = fakeProvider(app);
    const id = await providerId(intent.paymentId);
    await fake.complete(id, 'DECLINE'); // payment.failed
    await fake.complete(id, 'SUCCEED'); // payment.succeeded (retry on the same payment)
    const [failed, succeeded] = fake.takeDeliveries();
    expect(failed!.type).toBe('payment.failed');
    // The success arrives first, the stale failure afterwards.
    await postWebhook(app, succeeded!).expect(200);
    await drainWebhookInbox(checkoutDeps(app));
    await postWebhook(app, failed!).expect(200);
    await drainWebhookInbox(checkoutDeps(app));
    const booking = await detail(customer, bookingId);
    expect(booking.status).toBe('CONFIRMED');
    expect(booking.payment?.status).toBe('SUCCEEDED');
  });

  it('retries an event that arrives before its payment can be matched', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['A5']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    const [delivery] = fakeProvider(app).takeDeliveries();
    // Simulate the webhook overtaking our own write of the provider id and metadata.
    const body = JSON.parse(delivery!.rawBody.toString()) as { data: { paymentId: string } };
    body.data.paymentId = 'unknown';
    const raw = Buffer.from(JSON.stringify(body));
    const forged = {
      ...delivery!,
      rawBody: raw,
      headers: { 'fake-signature': fakeProvider(app).sign(raw) },
    };
    const savedId = await providerId(intent.paymentId);
    await sql.query(`UPDATE payments SET provider_payment_id = NULL WHERE id = $1`, [
      intent.paymentId,
    ]);
    await postWebhook(app, forged).expect(200);
    expect((await drainWebhookInbox(checkoutDeps(app))).retried).toBe(1);
    await sql.query(`UPDATE payments SET provider_payment_id = $2 WHERE id = $1`, [
      intent.paymentId,
      savedId,
    ]);
    await sql.query(`UPDATE payment_webhook_events SET next_attempt_at = now()`);
    expect((await drainWebhookInbox(checkoutDeps(app))).processed).toBe(1);
    expect((await detail(customer, bookingId)).status).toBe('CONFIRMED');
  });
});

describe('late payments and duplicate charges', () => {
  it('refunds a payment that succeeds after the seats went to someone else', async () => {
    const late = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(late, ['B1', 'B2']);
    // The payment window and the webhook grace have passed: the seats are free again by the
    // availability rule, and another customer takes them before the expiry job runs.
    await lapseBooking(sql, bookingId, 300);
    const other = await newCustomer();
    const otherHold = await other.holds
      .create(show.showId, [show.seat('B1'), show.seat('B2')])
      .expect(201);

    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    for (const delivery of fakeProvider(app).takeDeliveries()) {
      await postWebhook(app, delivery).expect(200);
    }
    loopback(app).resume();
    await settleWebhooks(app); // success → seats gone → refund → refund.succeeded webhook
    await settleWebhooks(app);
    loopback(app).pause();

    const booking = await detail(late, bookingId);
    expect(booking.status).toBe('REFUNDED');
    expect(booking.payment?.status).toBe('REFUNDED');
    const refund = await sql.query(
      `SELECT reason::text AS reason, status::text AS status FROM refunds WHERE booking_id = $1`,
      [bookingId],
    );
    expect(refund.rows).toEqual([{ reason: 'LATE_PAYMENT_NO_SEATS', status: 'SUCCEEDED' }]);
    // The other customer's hold is untouched.
    expect((await other.holds.get(otherHold.body.holdId).expect(200)).body.status).toBe('ACTIVE');
    expect(await seatStatus('B1')).toEqual({ status: 'HELD', booking_id: null });
    await other.holds.release(otherHold.body.holdId).expect(204);
  });

  it('expires after deadline + grace, then re-books the same seats for a late success', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['B3']);
    const fake = fakeProvider(app);
    const id = await providerId(intent.paymentId);
    await fake.complete(id, 'DELAY'); // PROCESSING: the bank is still deciding
    await lapseBooking(sql, bookingId, 900); // beyond the processing patience too
    const result = await expireOverdueBookings(checkoutDeps(app));
    expect(result.expired).toBe(1);
    expect((await detail(customer, bookingId)).status).toBe('EXPIRED');
    expect(await seatStatus('B3')).toEqual({ status: 'AVAILABLE', booking_id: null });

    await fake.settle(id, 'SUCCEED');
    for (const delivery of fake.takeDeliveries()) await postWebhook(app, delivery).expect(200);
    await drainWebhookInbox(checkoutDeps(app));
    const booking = await detail(customer, bookingId);
    expect(booking.status).toBe('CONFIRMED');
    expect(booking.tickets).toHaveLength(1);
    expect(await seatStatus('B3')).toEqual({ status: 'BOOKED', booking_id: bookingId });
  });

  it('refunds a second successful charge for an already confirmed booking', async () => {
    const customer = await newCustomer();
    const { bookingId, intent: first } = await bookAndStartPayment(customer, ['B4']);
    const fake = fakeProvider(app);
    await fake.complete(await providerId(first.paymentId), 'SUCCEED'); // webhook not delivered yet
    // The customer did not see the result and starts another attempt, which also succeeds.
    const second = paymentIntentResponseSchema.parse(
      (await customer.checkout.pay(bookingId).expect(201)).body,
    );
    await fake.complete(await providerId(second.paymentId), 'SUCCEED');
    loopback(app).resume();
    for (const delivery of fake.takeDeliveries()) await postWebhook(app, delivery).expect(200);
    await settleWebhooks(app);
    await settleWebhooks(app);
    loopback(app).pause();

    expect((await detail(customer, bookingId)).status).toBe('CONFIRMED');
    const refunds = await sql.query(
      `SELECT reason::text AS reason, status::text AS status FROM refunds WHERE booking_id = $1`,
      [bookingId],
    );
    expect(refunds.rows).toEqual([{ reason: 'DUPLICATE_PAYMENT', status: 'SUCCEEDED' }]);
    const statuses = await sql.query<{ status: string }>(
      `SELECT status::text AS status FROM payments WHERE booking_id = $1 ORDER BY status`,
      [bookingId],
    );
    expect(statuses.rows.map((r) => r.status)).toEqual(['REFUNDED', 'SUCCEEDED']);
  });
});

describe('reconciliation', () => {
  it('confirms a booking whose success webhook never arrived', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['C1']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    fakeProvider(app).takeDeliveries(); // the webhook is lost
    await sql.query(`UPDATE payments SET created_at = now() - interval '3 minutes' WHERE id = $1`, [
      intent.paymentId,
    ]);
    const result = await reconcileOpenPayments(checkoutDeps(app));
    expect(result.checked).toBe(1);
    expect((await detail(customer, bookingId)).status).toBe('CONFIRMED');
  });

  it('asks the provider before expiring: a paid booking past its deadline is confirmed', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['C2']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    fakeProvider(app).takeDeliveries();
    await lapseBooking(sql, bookingId, 130); // past deadline + grace, seats still held
    const result = await expireOverdueBookings(checkoutDeps(app));
    expect(result.expired).toBe(0);
    expect((await detail(customer, bookingId)).status).toBe('CONFIRMED');
  });

  it('expires an unpaid booking, cancels its attempt and releases everything', async () => {
    const customer = await newCustomer();
    const { bookingId, holdId, intent } = await bookAndStartPayment(customer, ['C3']);
    await lapseBooking(sql, bookingId, 130);
    expect((await expireOverdueBookings(checkoutDeps(app))).expired).toBe(1);
    expect((await detail(customer, bookingId)).status).toBe('EXPIRED');
    expect((await customer.holds.get(holdId).expect(200)).body.status).toBe('EXPIRED');
    expect(await seatStatus('C3')).toEqual({ status: 'AVAILABLE', booking_id: null });
    const remote = await fakeProvider(app).getPayment(await providerId(intent.paymentId));
    expect(remote.status).toBe('CANCELLED');
    // confirm-return afterwards only reports the truth.
    const status = await customer.checkout.confirmReturn(bookingId).expect(200);
    expect(status.body).toMatchObject({ status: 'CANCELLED', bookingStatus: 'EXPIRED' });
    expect((await customer.checkout.pay(bookingId).expect(409)).body.code).toBe(
      'INVALID_STATE_TRANSITION',
    );
  });

  it('confirm-return asks the provider and confirms without waiting for the webhook', async () => {
    const customer = await newCustomer();
    const { bookingId, intent } = await bookAndStartPayment(customer, ['C4']);
    await fakeProvider(app).complete(await providerId(intent.paymentId), 'SUCCEED');
    fakeProvider(app).takeDeliveries();
    const status = await customer.checkout.confirmReturn(bookingId).expect(200);
    expect(status.body).toMatchObject({ status: 'SUCCEEDED', bookingStatus: 'CONFIRMED' });
  });
});

describe('coupon usage limits under concurrency', () => {
  it('lets exactly one of two racing checkouts take the last use', async () => {
    await createCoupon(sql, { code: 'LASTONE', type: 'FLAT', value: 5000, usageLimitTotal: 1 });
    const [a, b] = [await newCustomer(), await newCustomer()];
    const holdA = await a.holds.create(show.showId, [show.seat('D1')]).expect(201);
    const holdB = await b.holds.create(show.showId, [show.seat('D2')]).expect(201);
    const quoteA = (await a.checkout.quote(holdA.body.holdId, 'LASTONE').expect(200)).body;
    const quoteB = (await b.checkout.quote(holdB.body.holdId, 'LASTONE').expect(200)).body;
    expect(quoteA.coupon.applied && quoteB.coupon.applied).toBe(true);
    const results = await Promise.all([
      a.checkout.create({
        holdId: holdA.body.holdId,
        quotedTotalMinor: quoteA.total.amountMinor,
        couponCode: 'LASTONE',
      }),
      b.checkout.create({
        holdId: holdB.body.holdId,
        quotedTotalMinor: quoteB.total.amountMinor,
        couponCode: 'LASTONE',
      }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    const loser = results.find((r) => r.status === 422)!;
    expect(loser.body).toMatchObject({
      code: 'COUPON_INVALID',
      meta: { reason: 'USAGE_LIMIT_REACHED' },
    });
    expect(
      await count(
        `SELECT count(*)::int AS n FROM coupon_redemptions WHERE status = 'RESERVED'`,
        [],
      ),
    ).toBe(1);

    // Cancelling the winner releases the use; the other customer can now have it.
    const winner = results.find((r) => r.status === 201)!;
    const [winnerApi, loserApi, loserHold] = winner === results[0] ? [a, b, holdB] : [b, a, holdA];
    await winnerApi.checkout.cancel(winner.body.bookingId).expect(200);
    const retry = (await loserApi.checkout.quote(loserHold.body.holdId, 'LASTONE').expect(200))
      .body;
    expect(retry.coupon).toEqual({ code: 'LASTONE', applied: true });
    await loserApi.holds.release(loserHold.body.holdId).expect(204);
  });
});
