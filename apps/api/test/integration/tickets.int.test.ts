import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  paymentIntentResponseSchema,
  ticketListResponseSchema,
  ticketVerifyResponseSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TicketSigner } from '../../src/modules/ticketing/ticket-signer.js';
import { bootApp } from '../helpers/app.js';
import { localDate, userWithRole } from '../helpers/catalog-fixtures.js';
import { checkoutApi, settleWebhooks } from '../helpers/checkout.js';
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
let customer: ReturnType<typeof checkoutApi>;
let holds: ReturnType<typeof holdsApi>;
let scanner: ReturnType<typeof checkoutApi>;
let tokens: { ticketId: string; qr: string }[];
let bookingId: string;

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  const [c] = await createCustomers(app, db.url, 1);
  customer = checkoutApi(app, c!.token);
  holds = holdsApi(app, c!.token);

  // A door scanner: STAFF with the SCANNER role at this theatre.
  const email = `scanner-${randomUUID()}@example.com`;
  const token = await userWithRole(app, db.url, email, 'STAFF');
  await sql.query(
    `INSERT INTO venue_staff_roles (user_id, venue_id, role)
     SELECT id, $2, 'SCANNER' FROM users WHERE email = $1`,
    [email, show.venueId],
  );
  scanner = checkoutApi(app, token);

  const hold = await holds.create(show.showId, [show.seat('A1'), show.seat('A2')]).expect(201);
  const booking = await customer
    .create({ holdId: hold.body.holdId, quotedTotalMinor: 40000 })
    .expect(201);
  bookingId = booking.body.bookingId;
  const intent = paymentIntentResponseSchema.parse(
    (await customer.pay(bookingId).expect(201)).body,
  );
  await customer.fakeComplete(intent.paymentId).expect(200);
  await settleWebhooks(app);
  tokens = ticketListResponseSchema.parse(
    (await customer.tickets(bookingId).expect(200)).body,
  ).tickets;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('POST /tickets/verify', () => {
  it('admits a ticket exactly once under 10 concurrent scans', async () => {
    const scans = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        scanner.verify({ qr: tokens[0]!.qr, showId: show.showId, deviceId: `gate-${i}` }),
      ),
    );
    const results = scans.map((s) => ticketVerifyResponseSchema.parse(s.body));
    expect(results.filter((r) => r.result === 'ACCEPTED')).toHaveLength(1);
    const repeats = results.filter((r) => r.result === 'ALREADY_USED');
    expect(repeats).toHaveLength(9);
    const accepted = results.find((r) => r.result === 'ACCEPTED')!;
    expect(accepted.seatLabel).toBe('A1');
    expect(new Set(repeats.map((r) => r.firstScannedAt)).size).toBe(1);
    const rows = await sql.query<{ result: string; n: number }>(
      `SELECT result::text AS result, count(*)::int AS n FROM ticket_scans
       WHERE ticket_id = $1 GROUP BY result ORDER BY result`,
      [tokens[0]!.ticketId],
    );
    expect(rows.rows).toEqual([
      { result: 'ACCEPTED', n: 1 },
      { result: 'ALREADY_USED', n: 9 },
    ]);
  });

  it('reports the wrong show and forged or garbled codes, and records them', async () => {
    // Another show at the same theatre, two days later.
    const category = await sql.query<{ id: string }>(
      `SELECT id FROM seat_categories WHERE venue_id = $1 LIMIT 1`,
      [show.venueId],
    );
    const otherShowId = await show.admin.create('/shows', {
      eventId: show.movieId,
      hallId: show.hallId,
      startsAt: `${localDate('Asia/Kolkata', 5)}T14:00:00+05:30`,
      format: '2D',
      prices: [{ categoryId: category.rows[0]!.id, amountMinor: 20000 }],
    });
    const wrong = await scanner
      .verify({ qr: tokens[1]!.qr, showId: otherShowId, deviceId: 'gate-1' })
      .expect(200);
    expect(wrong.body).toMatchObject({ result: 'WRONG_SHOW', seatLabel: 'A2' });

    const forged = TicketSigner.fromPem(undefined).sign({
      ticketId: tokens[1]!.ticketId,
      showId: show.showId,
      seatLabel: 'A2',
      bookingRef: 'AAAAAAAA',
      issuedAt: new Date(),
    });
    for (const qr of [forged, 'v1.garbage.data', tokens[1]!.qr.slice(0, -2) + 'AA']) {
      const res = await scanner.verify({ qr, showId: show.showId, deviceId: 'gate-1' }).expect(200);
      expect(res.body).toMatchObject({ result: 'BAD_SIGNATURE', seatLabel: null });
    }
    const bad = await sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ticket_scans WHERE result = 'BAD_SIGNATURE' AND ticket_id IS NULL`,
    );
    expect(bad.rows[0]!.n).toBe(3);
  });

  it('is for staff of the theatre only', async () => {
    expect(
      (await customer.verify({ qr: tokens[1]!.qr, showId: show.showId, deviceId: 'x' })).status,
    ).toBe(403);
    // Staff of another theatre (no role at this one).
    const outsider = checkoutApi(
      app,
      await userWithRole(app, db.url, `staff-${randomUUID()}@example.com`, 'STAFF'),
    );
    const res = await outsider.verify({ qr: tokens[1]!.qr, showId: show.showId, deviceId: 'x' });
    expect(res.status).toBe(403);
    expect((await scanner.verify({ qr: '', showId: show.showId, deviceId: 'x' })).status).toBe(400);
  });

  it('shows VOID for tickets of a cancelled booking', async () => {
    await customer.cancel(bookingId).expect(202);
    const res = await scanner
      .verify({ qr: tokens[1]!.qr, showId: show.showId, deviceId: 'gate-3' })
      .expect(200);
    expect(res.body.result).toBe('VOID');
  });
});

describe('ticket QR images', () => {
  it('serves the QR only to the ticket owner', async () => {
    const [stranger] = await createCustomers(app, db.url, 1);
    expect((await checkoutApi(app, stranger!.token).qr(tokens[0]!.ticketId)).status).toBe(404);
    expect((await customer.qr(randomUUID())).status).toBe(404);
    const svg = await customer.qr(tokens[0]!.ticketId).expect(200);
    expect(svg.headers['cache-control']).toContain('no-store');
  });
});
