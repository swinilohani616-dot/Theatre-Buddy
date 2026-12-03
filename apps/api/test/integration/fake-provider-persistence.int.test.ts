import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { paymentIntentResponseSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPaymentProvider } from '../../src/modules/payments/payments.module.js';
import type { FakePaymentProvider } from '../../src/modules/payments/providers/fake-payment.provider.js';
import { opsApi, until } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { userWithRole } from '../helpers/catalog-fixtures.js';
import { checkoutApi, fakeProvider, lapseBooking, loopback } from '../helpers/checkout.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, testConfig, type TestDatabase } from '../helpers/test-database.js';

/**
 * Phase 7 known issue, fixed in 8B: the FAKE provider kept its payments in process memory, so
 * the worker could not see payments the API had created. Its state now lives in PostgreSQL.
 * Proven here with a real, separate worker process (`dist/src/worker.js`).
 */

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let worker: ChildProcess | undefined;
let workerLog = '';

async function startBooking(token: string, label: string) {
  const hold = await holdsApi(app, token)
    .create(show.showId, [show.seat(label)])
    .expect(201);
  const checkout = checkoutApi(app, token);
  const quote = await checkout.quote(hold.body.holdId).expect(200);
  const booking = await checkout
    .create({ holdId: hold.body.holdId, quotedTotalMinor: quote.body.total.amountMinor })
    .expect(201);
  const intent = paymentIntentResponseSchema.parse(
    (await checkout.pay(booking.body.bookingId).expect(201)).body,
  );
  const { rows } = await sql.query<{ provider_payment_id: string }>(
    `SELECT provider_payment_id FROM payments WHERE id = $1`,
    [intent.paymentId],
  );
  return {
    bookingId: booking.body.bookingId as string,
    providerPaymentId: rows[0]!.provider_payment_id,
  };
}

async function bookingStatus(id: string): Promise<string> {
  const { rows } = await sql.query<{ status: string }>(
    `SELECT status::text AS status FROM bookings WHERE id = $1`,
    [id],
  );
  return rows[0]!.status;
}

beforeAll(async () => {
  // The worker process runs the compiled code: make sure it is current.
  execFileSync(
    process.execPath,
    [createRequire(import.meta.url).resolve('typescript/bin/tsc'), '-b', 'tsconfig.build.json'],
    { cwd: API_ROOT, stdio: 'pipe' },
  );
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
}, 120_000);

afterAll(async () => {
  if (worker && worker.exitCode === null) {
    const exited = new Promise((resolve) => worker!.once('exit', resolve));
    worker.kill('SIGTERM');
    await exited;
  }
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('FAKE provider state in PostgreSQL', () => {
  it('a second provider instance (another process’s memory) sees and refunds the payment once', async () => {
    const [customer] = await createCustomers(app, db.url, 1);
    const { providerPaymentId } = await startBooking(customer!.token, 'A1');
    loopback(app).pause();
    try {
      await fakeProvider(app).complete(providerPaymentId);
    } finally {
      fakeProvider(app).takeDeliveries();
      loopback(app).resume();
    }
    const pool = new pg.Pool({ connectionString: db.url, max: 4 });
    try {
      const other = createPaymentProvider(
        testConfig(db.url),
        undefined,
        pool,
      ) as FakePaymentProvider;
      expect((await other.getPayment(providerPaymentId)).status).toBe('SUCCEEDED');
      // Both "processes" refund at once with the same key: one refund at the provider.
      const input = {
        providerPaymentId,
        amountMinor: 20000,
        idempotencyKey: `refund-test-${providerPaymentId}`,
        reason: 'ADMIN' as const,
      };
      const [a, b] = await Promise.all([other.refund(input), fakeProvider(app).refund(input)]);
      expect(a).toEqual(b);
      expect((await fakeProvider(app).getPayment(providerPaymentId)).status).toBe('REFUNDED');
      const { rows } = await sql.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM fake_provider_refunds WHERE provider_payment_id = $1`,
        [providerPaymentId],
      );
      expect(rows[0]!.n).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('a payment created by the API is reconciled and refunded by the worker process', async () => {
    const [customer] = await createCustomers(app, db.url, 1);
    const { bookingId, providerPaymentId } = await startBooking(customer!.token, 'B1');
    // The customer pays, but the webhook never reaches us.
    loopback(app).pause();
    try {
      await fakeProvider(app).complete(providerPaymentId);
    } finally {
      fakeProvider(app).takeDeliveries();
      loopback(app).resume();
    }
    await lapseBooking(sql, bookingId, 130);
    expect(await bookingStatus(bookingId)).toBe('PENDING_PAYMENT');

    worker = spawn(process.execPath, ['dist/src/worker.js'], {
      cwd: API_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        LOG_LEVEL: 'warn',
        DATABASE_URL: db.url,
        PAYMENT_PROVIDER: 'FAKE',
        WORKER_STATUS_PORT: '0',
        // Emails are not part of this test: point SMTP nowhere (sending just retries).
        SMTP_URL: 'smtp://127.0.0.1:9',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    worker.stdout?.on('data', (chunk: Buffer) => (workerLog += chunk.toString()));
    worker.stderr?.on('data', (chunk: Buffer) => (workerLog += chunk.toString()));

    // The worker's booking-expiry job asks its provider first: it finds the payment the API
    // created (before 8B: "no such payment" → cancelled and expired) and confirms the booking.
    await until(async () => (await bookingStatus(bookingId)) === 'CONFIRMED', 20_000).catch(
      (error: unknown) => {
        throw new Error(`${String(error)}\nworker log:\n${workerLog}`);
      },
    );

    // Cancelling the show makes the worker refund it through the same provider.
    const ops = opsApi(app, await userWithRole(app, db.url, 'xproc@example.com', 'PLATFORM_ADMIN'));
    await ops
      .post(`/shows/${show.showId}/cancel`, { reason: 'Power cut', notifyCustomers: false })
      .expect(200);
    await until(async () => (await bookingStatus(bookingId)) === 'REFUNDED', 20_000).catch(
      (error: unknown) => {
        throw new Error(`${String(error)}\nworker log:\n${workerLog}`);
      },
    );
    const { rows } = await sql.query<{ status: string; reason: string }>(
      `SELECT status::text AS status, reason::text AS reason FROM refunds WHERE booking_id = $1`,
      [bookingId],
    );
    expect(rows).toEqual([{ status: 'SUCCEEDED', reason: 'SHOW_CANCELLED' }]);
    expect((await fakeProvider(app).getPayment(providerPaymentId)).status).toBe('REFUNDED');
  });
});
