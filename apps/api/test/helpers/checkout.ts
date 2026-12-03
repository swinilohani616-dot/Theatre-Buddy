import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import { CHECKOUT_DEPS } from '../../src/modules/bookings/checkout-deps.js';
import type {
  EmailSender,
  OutgoingEmail,
} from '../../src/modules/notifications/smtp-email-sender.js';
import type { PaymentDeps } from '../../src/modules/payments/application/record-payment-status.js';
import { drainWebhookInbox } from '../../src/modules/payments/application/webhooks.js';
import {
  FakePaymentProvider,
  type FakeWebhookDelivery,
} from '../../src/modules/payments/providers/fake-payment.provider.js';
import { FakeWebhookLoopback } from '../../src/modules/payments/providers/fake-webhook-loopback.js';
import { PAYMENT_PROVIDER } from '../../src/modules/payments/providers/payment-provider.interface.js';
import { TicketSigner } from '../../src/modules/ticketing/ticket-signer.js';

/** The API's own checkout dependencies (pool, FAKE provider, ticket key), for running jobs in-process. */
export function checkoutDeps(app: INestApplication): PaymentDeps {
  return app.get<PaymentDeps>(CHECKOUT_DEPS, { strict: false });
}

export const fakeProvider = (app: INestApplication) =>
  app.get<FakePaymentProvider>(PAYMENT_PROVIDER, { strict: false });

export const loopback = (app: INestApplication) => app.get(FakeWebhookLoopback, { strict: false });

export const ticketSigner = (app: INestApplication) => app.get(TicketSigner, { strict: false });

/** Lets FAKE webhooks reach the inbox, then processes the inbox like the worker does. */
export async function settleWebhooks(app: INestApplication): Promise<void> {
  await loopback(app).settled();
  await drainWebhookInbox(checkoutDeps(app));
}

/** Posts a FAKE webhook delivery to the real HTTP endpoint (signature checked on the raw body). */
export function postWebhook(app: INestApplication, delivery: FakeWebhookDelivery) {
  return request(app.getHttpServer())
    .post('/api/v1/payments/webhooks/fake')
    .set('Content-Type', 'application/json')
    .set(delivery.headers)
    .send(delivery.rawBody.toString('utf8'));
}

/** Thin HTTP client for checkout as one customer. */
export function checkoutApi(app: INestApplication, token: string) {
  const server = () => request(app.getHttpServer());
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    quote: (holdId: string, couponCode?: string) =>
      auth(server().post('/api/v1/bookings/quote')).send({ holdId, couponCode }),
    create: (
      body: { holdId: string; quotedTotalMinor: number; couponCode?: string },
      key: string = randomUUID(),
    ) => auth(server().post('/api/v1/bookings')).set('Idempotency-Key', key).send(body),
    get: (bookingId: string) => auth(server().get(`/api/v1/bookings/${bookingId}`)),
    mine: (query = '') => auth(server().get(`/api/v1/me/bookings${query}`)),
    cancel: (bookingId: string, key: string = randomUUID()) =>
      auth(server().post(`/api/v1/bookings/${bookingId}/cancel`)).set('Idempotency-Key', key),
    pay: (bookingId: string, key: string = randomUUID()) =>
      auth(server().post(`/api/v1/bookings/${bookingId}/payments`)).set('Idempotency-Key', key),
    latest: (bookingId: string) =>
      auth(server().get(`/api/v1/bookings/${bookingId}/payments/latest`)),
    confirmReturn: (bookingId: string) =>
      auth(server().post(`/api/v1/bookings/${bookingId}/payments/confirm-return`)),
    fakeComplete: (paymentId: string, outcome: 'SUCCEED' | 'DECLINE' = 'SUCCEED') =>
      auth(server().post(`/api/v1/payments/fake/${paymentId}/complete`)).send({ outcome }),
    tickets: (bookingId: string) => auth(server().get(`/api/v1/bookings/${bookingId}/tickets`)),
    qr: (ticketId: string) => auth(server().get(`/api/v1/tickets/${ticketId}/qr.svg`)),
    verify: (body: { qr: string; showId: string; deviceId: string }) =>
      auth(server().post('/api/v1/tickets/verify')).send(body),
  };
}

/** An EmailSender that records instead of sending (the Mailpit path has its own test). */
export class RecordingEmailSender implements EmailSender {
  readonly sent: OutgoingEmail[] = [];
  send(email: OutgoingEmail): Promise<{ messageId: string }> {
    this.sent.push(email);
    return Promise.resolve({ messageId: `<${randomUUID()}@test>` });
  }
  close(): void {}
}

/** Sets the theatre's tax rate and convenience fee (pricing tests). */
export async function setVenuePricing(
  client: pg.Client,
  venueId: string,
  pricing: { taxRateBps: number; feeMinor: number },
): Promise<void> {
  await client.query(
    `UPDATE venues SET tax_rate_bps = $2, convenience_fee_minor = $3 WHERE id = $1`,
    [venueId, pricing.taxRateBps, pricing.feeMinor],
  );
}

/** Creates a coupon directly (there is no admin coupon API until Phase 8). */
export async function createCoupon(
  client: pg.Client,
  coupon: {
    code: string;
    type: 'PERCENT' | 'FLAT';
    value: number;
    usageLimitTotal?: number | null;
    usageLimitPerUser?: number | null;
    maxDiscountMinor?: number | null;
  },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO coupons (code, discount_type, discount_value, usage_limit_total,
       usage_limit_per_user, max_discount_minor)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      coupon.code,
      coupon.type,
      coupon.value,
      coupon.usageLimitTotal ?? null,
      coupon.usageLimitPerUser ?? null,
      coupon.maxDiscountMinor ?? null,
    ],
  );
  return rows[0]!.id;
}

/** Moves a booking's payment deadline (and its hold and seats) into the past. */
export async function lapseBooking(
  client: pg.Client,
  bookingId: string,
  secondsAgo: number,
): Promise<void> {
  await client.query(
    `UPDATE bookings SET payment_deadline = now() - make_interval(secs => $2) WHERE id = $1`,
    [bookingId, secondsAgo],
  );
  await client.query(
    `UPDATE seat_holds h SET expires_at = b.payment_deadline
     FROM bookings b WHERE b.id = $1 AND h.id = b.hold_id`,
    [bookingId],
  );
  await client.query(
    `UPDATE show_seats ss SET held_until = b.payment_deadline + interval '120 seconds'
     FROM bookings b WHERE b.id = $1 AND ss.hold_id = b.hold_id AND ss.status = 'HELD'`,
    [bookingId],
  );
}
