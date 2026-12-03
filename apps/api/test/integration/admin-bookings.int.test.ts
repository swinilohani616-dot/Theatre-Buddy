import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { adminBookingDetailSchema, adminBookingPageSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditActions, bookAndPay, opsApi } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { localDate, userWithRole } from '../helpers/catalog-fixtures.js';
import { checkoutApi, settleWebhooks } from '../helpers/checkout.js';
import { createCustomers, createOnSaleShow, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let ops: ReturnType<typeof opsApi>;
let first: string;
let second: string;
let firstRef: string;
let customerEmail: string;

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  ops = opsApi(app, await userWithRole(app, db.url, 'support@example.com', 'PLATFORM_ADMIN'));
  const [a, b] = await createCustomers(app, db.url, 2);
  first = await bookAndPay(app, show, a!.token, ['B7', 'B8']);
  second = await bookAndPay(app, show, b!.token, ['C1']);
  const { rows } = await sql.query<{ booking_ref: string; email: string }>(
    `SELECT b.booking_ref, u.email FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.id = $1`,
    [first],
  );
  firstRef = rows[0]!.booking_ref;
  customerEmail = rows[0]!.email;
  // A door scan, so the detail shows it.
  const tickets = await checkoutApi(app, a!.token).tickets(first).expect(200);
  const token = (tickets.body as { tickets: { qr: string }[] }).tickets[0]!.qr;
  const scanner = await userWithRole(
    app,
    db.url,
    `scanner-${randomUUID()}@example.com`,
    'PLATFORM_ADMIN',
  );
  await checkoutApi(app, scanner).verify({
    qr: token,
    showId: show.showId,
    deviceId: 'gate-1',
  });
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('booking search', () => {
  const search = async (query: string) =>
    adminBookingPageSchema.parse((await ops.get(`/bookings?${query}`).expect(200)).body);

  it('finds bookings by reference, email, show, date and status', async () => {
    expect((await search(`ref=${firstRef.toLowerCase()}`)).items.map((b) => b.id)).toEqual([first]);
    expect((await search(`email=${customerEmail.slice(0, 15)}`)).items.map((b) => b.id)).toEqual([
      first,
    ]);
    expect((await search(`showId=${show.showId}`)).items.map((b) => b.id)).toEqual([second, first]);
    expect((await search(`date=${localDate('Asia/Kolkata', 3)}`)).items).toHaveLength(2);
    expect((await search(`date=${localDate('Asia/Kolkata', 4)}`)).items).toHaveLength(0);
    expect((await search('status=REFUNDED')).items).toHaveLength(0);
    const page = await search(`showId=${show.showId}&limit=1`);
    expect(page.items[0]!.seatLabels).toEqual(['C1']);
    expect((await search(`showId=${show.showId}&cursor=${page.nextCursor}`)).items[0]!.id).toBe(
      first,
    );
    await ops.get('/bookings?ref=not-a-ref!').expect(400);
  });

  it('shows the detail: seats, payment, tickets with scans and a timeline', async () => {
    const detail = adminBookingDetailSchema.parse(
      (await ops.get(`/bookings/${first}`).expect(200)).body,
    );
    expect(detail.bookingRef).toBe(firstRef);
    expect(detail.seats.map((s) => s.label)).toEqual(['B7', 'B8']);
    expect(detail.payments.map((p) => p.status)).toEqual(['SUCCEEDED']);
    expect(detail.tickets[0]!.scans.map((s) => s.result)).toEqual(['ACCEPTED']);
    expect(detail.timeline.map((t) => t.title)).toEqual(
      expect.arrayContaining(['Booking created', 'Payment succeeded']),
    );
    expect(detail.refundable).toEqual({ allowed: true, reason: null });
    await ops.get(`/bookings/${randomUUID()}`).expect(404);
  });
});

describe('admin refund', () => {
  it('refunds in full once, replays the same key, refuses a second refund', async () => {
    const key = randomUUID();
    const refund = () =>
      ops
        .post(`/bookings/${second}/refund`, { reason: 'Seat was broken' })
        .set('Idempotency-Key', key);
    const res = await refund().expect(202);
    expect(res.body).toMatchObject({
      bookingId: second,
      status: 'REFUND_PENDING',
      refund: { amount: { amountMinor: 20000 } },
    });
    const replay = await refund().expect(202);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(res.body);
    await ops
      .post(`/bookings/${second}/refund`, { reason: 'Again' })
      .set('Idempotency-Key', randomUUID())
      .expect(409);
    await ops.post(`/bookings/${first}/refund`, { reason: 'No key' }).expect(400);
    await settleWebhooks(app);

    const detail = adminBookingDetailSchema.parse(
      (await ops.get(`/bookings/${second}`).expect(200)).body,
    );
    expect(detail.status).toBe('REFUNDED');
    expect(detail.refunds.map((r) => [r.reason, r.status])).toEqual([['ADMIN', 'SUCCEEDED']]);
    expect(detail.tickets.map((t) => t.status)).toEqual(['VOID']);
    expect(detail.refundable.allowed).toBe(false);
    expect(detail.timeline.map((t) => t.title)).toContain('Refunded by an admin');
    expect(detail.timeline.find((t) => t.kind === 'ADMIN')).toMatchObject({
      actorEmail: 'support@example.com',
      detail: 'Seat was broken',
    });
    expect(await auditActions(sql, 'booking', second)).toEqual(['booking.refund']);
    const { rows } = await sql.query(
      `SELECT status::text AS status FROM show_seats WHERE show_id = $1 AND seat_id = $2`,
      [show.showId, show.seat('C1')],
    );
    expect(rows).toEqual([{ status: 'AVAILABLE' }]);
  });
});
