import type { INestApplication } from '@nestjs/common';
import { paymentIntentResponseSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB_POOL } from '../../src/platform/database/database.module.js';
import { WorkerRuntime } from '../../src/worker-runtime.js';
import { bootApp } from '../helpers/app.js';
import {
  checkoutApi,
  checkoutDeps,
  lapseBooking,
  RecordingEmailSender,
  ticketSigner,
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

async function until(check: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the worker');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('worker checkout jobs', () => {
  it('processes the webhook inbox, sends the email once, and expires unpaid bookings', async () => {
    const sender = new RecordingEmailSender();
    const deps = checkoutDeps(app);
    const worker = new WorkerRuntime({
      pool: app.get(DB_POOL),
      databaseUrl: db.url,
      logger: pino({ level: 'silent' }),
      intervals: {
        leaderMs: 100,
        relayPollMs: 100,
        webhookPollMs: 200,
        bookingExpiryMs: 200,
        emailPollMs: 200,
      },
      checkout: {
        payments: deps,
        email: { pool: deps.pool, sender, signer: ticketSigner(app), webBaseUrl: 'http://x.test' },
      },
    });
    const [customer] = await createCustomers(app, db.url, 2);
    const holds = holdsApi(app, customer!.token);
    const checkout = checkoutApi(app, customer!.token);
    try {
      await worker.start();

      // Paid: the FAKE webhook lands in the inbox; the worker (woken by LISTEN) confirms.
      const hold = await holds.create(show.showId, [show.seat('A1')]).expect(201);
      const booking = await checkout
        .create({ holdId: hold.body.holdId, quotedTotalMinor: 20000 })
        .expect(201);
      const intent = paymentIntentResponseSchema.parse(
        (await checkout.pay(booking.body.bookingId).expect(201)).body,
      );
      await checkout.fakeComplete(intent.paymentId).expect(200);
      await until(
        async () => (await checkout.get(booking.body.bookingId)).body.status === 'CONFIRMED',
      );
      await until(() => Promise.resolve(sender.sent.length === 1));
      const log = await sql.query(
        `SELECT status::text AS status FROM notification_log WHERE booking_id = $1`,
        [booking.body.bookingId],
      );
      expect(log.rows).toEqual([{ status: 'SENT' }]);

      // Unpaid past deadline + grace: the expiry job reconciles, then expires.
      const hold2 = await holds.create(show.showId, [show.seat('A2')]).expect(201);
      const booking2 = await checkout
        .create({ holdId: hold2.body.holdId, quotedTotalMinor: 20000 })
        .expect(201);
      await checkout.pay(booking2.body.bookingId).expect(201);
      await lapseBooking(sql, booking2.body.bookingId, 130);
      await until(
        async () => (await checkout.get(booking2.body.bookingId)).body.status === 'EXPIRED',
      );
      expect(sender.sent).toHaveLength(1);
      expect(worker.status().jobs.map((j) => j.name)).toEqual(
        expect.arrayContaining([
          'webhook-inbox',
          'booking-expiry',
          'payment-reconciliation',
          'refunds',
          'confirmation-email',
        ]),
      );
    } finally {
      await worker.stop();
    }
  });
});
