import type { INestApplication } from '@nestjs/common';
import {
  adminShowDetailSchema,
  cancelShowResponseSchema,
  paymentIntentResponseSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processShowCancellations } from '../../src/modules/admin-operations/application/show-cancellation.js';
import { sendQueuedConfirmationEmails } from '../../src/modules/notifications/application/confirmation-email.job.js';
import { auditActions, bookAndPay, opsApi } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { userWithRole } from '../helpers/catalog-fixtures.js';
import {
  checkoutApi,
  checkoutDeps,
  RecordingEmailSender,
  settleWebhooks,
  ticketSigner,
} from '../helpers/checkout.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  type OnSaleShow,
} from '../helpers/reservations.js';
import {
  createTestDatabase,
  reservationInvariantViolations,
  type TestDatabase,
} from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let ops: ReturnType<typeof opsApi>;
let customers: { id: string; token: string }[];
const confirmed: string[] = [];
let activeHoldId: string;
let pending: { bookingId: string; paymentId: string; token: string };

const runJob = () =>
  processShowCancellations(checkoutDeps(app), { batchSize: 2, settleSeconds: 0 });

async function bookingStatuses(): Promise<Record<string, string>> {
  const { rows } = await sql.query<{ id: string; status: string }>(
    `SELECT id, status::text AS status FROM bookings WHERE show_id = $1`,
    [show.showId],
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.status]));
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  ops = opsApi(app, await userWithRole(app, db.url, 'cancel-admin@example.com', 'PLATFORM_ADMIN'));
  customers = await createCustomers(app, db.url, 6);

  // Four confirmed bookings, one customer still choosing seats, one in the middle of paying.
  const seats = [['A1', 'A2'], ['A3'], ['B1', 'B2', 'B3'], ['C4']];
  for (const [i, labels] of seats.entries()) {
    confirmed.push(await bookAndPay(app, show, customers[i]!.token, labels));
  }
  activeHoldId = (
    await holdsApi(app, customers[4]!.token)
      .create(show.showId, [show.seat('D1')])
      .expect(201)
  ).body.holdId;
  const payer = customers[5]!;
  const hold = await holdsApi(app, payer.token)
    .create(show.showId, [show.seat('D2')])
    .expect(201);
  const checkout = checkoutApi(app, payer.token);
  const quote = await checkout.quote(hold.body.holdId).expect(200);
  const booking = await checkout
    .create({ holdId: hold.body.holdId, quotedTotalMinor: quote.body.total.amountMinor })
    .expect(201);
  const intent = paymentIntentResponseSchema.parse(
    (await checkout.pay(booking.body.bookingId).expect(201)).body,
  );
  pending = { bookingId: booking.body.bookingId, paymentId: intent.paymentId, token: payer.token };
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('cancel a show with a mass refund', () => {
  it('cancels at once and reports the work still to do', async () => {
    const res = await ops
      .post(`/shows/${show.showId}/cancel`, { reason: 'Projector failure', notifyCustomers: true })
      .expect(200);
    const body = cancelShowResponseSchema.parse(res.body);
    expect(body.status).toBe('CANCELLED');
    expect(body.cancellation).toMatchObject({
      status: 'IN_PROGRESS',
      reason: 'Projector failure',
      notifyCustomers: true,
      bookingsProcessed: 0,
      bookingsRemaining: 4,
    });
    // Nothing more can be held.
    const late = await holdsApi(app, customers[0]!.token).create(show.showId, [show.seat('D9')]);
    expect(late.body.code).toBe('SHOW_NOT_ON_SALE');
    // Repeating the cancel is harmless and audited once.
    await ops.post(`/shows/${show.showId}/cancel`).expect(200);
    expect(await auditActions(sql, 'show', show.showId)).toEqual(
      expect.arrayContaining(['show.cancel']),
    );
    expect(
      (await auditActions(sql, 'show', show.showId)).filter((a) => a === 'show.cancel'),
    ).toHaveLength(1);
  });

  it('the worker refunds in batches, idempotently, even when run twice at once', async () => {
    // Two runs at the same time (two workers, or a slow run overlapping the next).
    await Promise.all([runJob(), runJob()]);
    const progress = adminShowDetailSchema.parse(
      (await ops.get(`/shows/${show.showId}`).expect(200)).body,
    ).cancellation!;
    expect(progress.status).toBe('IN_PROGRESS');
    expect(progress.holdsReleased).toBe(2);

    for (let i = 0; i < 10 && (await runJob()).completed === 0; i++);
    const done = adminShowDetailSchema.parse(
      (await ops.get(`/shows/${show.showId}`)).body,
    ).cancellation!;
    expect(done).toMatchObject({
      status: 'DONE',
      bookingsProcessed: 4,
      bookingsRemaining: 0,
      holdsReleased: 2,
      refunds: { succeeded: 4, pending: 0, failed: 0 },
      lastError: null,
    });

    // Running again changes nothing.
    expect(await runJob()).toEqual({
      shows: 0,
      holdsReleased: 0,
      bookingsRefunded: 0,
      completed: 0,
    });
    await settleWebhooks(app);

    const statuses = await bookingStatuses();
    for (const id of confirmed) expect(statuses[id]).toBe('REFUNDED');
    const { rows: refunds } = await sql.query<{ booking_id: string; n: number; status: string }>(
      `SELECT booking_id, count(*)::int AS n, min(status::text) AS status FROM refunds
       WHERE booking_id = ANY($1::uuid[]) GROUP BY booking_id`,
      [confirmed],
    );
    expect(refunds).toHaveLength(4);
    expect(refunds.every((r) => r.n === 1 && r.status === 'SUCCEEDED')).toBe(true);
    const { rows: payments } = await sql.query<{ status: string }>(
      `SELECT DISTINCT status::text AS status FROM payments WHERE booking_id = ANY($1::uuid[])`,
      [confirmed],
    );
    expect(payments).toEqual([{ status: 'REFUNDED' }]);
    // The provider refunded each payment once.
    const { rows: providerRefunds } = await sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM fake_provider_refunds`,
    );
    expect(providerRefunds[0]!.n).toBe(4);
  });

  it('voids tickets, frees every seat, ends the holds and audits each refund', async () => {
    const { rows: tickets } = await sql.query<{ status: string }>(
      `SELECT DISTINCT status::text AS status FROM tickets WHERE show_id = $1`,
      [show.showId],
    );
    expect(tickets).toEqual([{ status: 'VOID' }]);
    const { rows: seats } = await sql.query<{ status: string }>(
      `SELECT DISTINCT status::text AS status FROM show_seats WHERE show_id = $1`,
      [show.showId],
    );
    expect(seats).toEqual([{ status: 'AVAILABLE' }]);
    const { rows: holds } = await sql.query<{ status: string; reason: string }>(
      `SELECT status::text AS status, release_reason AS reason FROM seat_holds
       WHERE show_id = $1 AND status NOT IN ('CONVERTED')`,
      [show.showId],
    );
    expect(holds).toEqual([
      { status: 'RELEASED', reason: 'SHOW_CANCELLED' },
      { status: 'RELEASED', reason: 'SHOW_CANCELLED' },
    ]);
    for (const id of confirmed) {
      expect(await auditActions(sql, 'booking', id)).toEqual(['booking.refund.show_cancelled']);
    }
    expect(await auditActions(sql, 'show', show.showId)).toContain('show.cancellation.completed');
    expect(await reservationInvariantViolations(db.url)).toEqual([]);
    expect(activeHoldId).toBeTruthy();
  });

  it('emails each customer once that the show is cancelled', async () => {
    const sender = new RecordingEmailSender();
    const deps = {
      pool: checkoutDeps(app).pool,
      sender,
      signer: ticketSigner(app),
      webBaseUrl: 'http://x.test',
    };
    await sendQueuedConfirmationEmails(deps, 50);
    await sendQueuedConfirmationEmails(deps, 50);
    const cancelled = sender.sent.filter((m) => m.subject.startsWith('Cancelled:'));
    expect(cancelled).toHaveLength(4);
    expect(cancelled[0]!.text).toContain('Projector failure');
    expect(cancelled[0]!.text).toMatch(/refunding ₹/);
  });

  it('a payment completed after the cancellation is refunded, never sold', async () => {
    await checkoutApi(app, pending.token).fakeComplete(pending.paymentId).expect(200);
    await settleWebhooks(app);
    await settleWebhooks(app);
    const statuses = await bookingStatuses();
    expect(statuses[pending.bookingId]).toBe('REFUNDED');
    const { rows } = await sql.query<{ reason: string; status: string }>(
      `SELECT reason::text AS reason, status::text AS status FROM refunds WHERE booking_id = $1`,
      [pending.bookingId],
    );
    expect(rows).toEqual([{ reason: 'LATE_PAYMENT_NO_SEATS', status: 'SUCCEEDED' }]);
    expect(await reservationInvariantViolations(db.url)).toEqual([]);
  });
});
