import type { INestApplication } from '@nestjs/common';
import { groupRecommendationResponseSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootApp } from '../helpers/app.js';
import {
  adminApi,
  localDate,
  publishSimpleLayout,
  userWithRole,
} from '../helpers/catalog-fixtures.js';
import { holdSeatsDirectly, insertBookingRow, resetHolds } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
const ids: Record<string, string> = {};
/** A real booking for BOOKED seats (show_seats.booking_id has a foreign key since Phase 7b). */
let bookingId: string;
const FAKE_ID = '01900000-0000-7000-8000-000000000001';

const ask = (body: object, showId = ids.show!) =>
  request(app.getHttpServer()).post(`/api/v1/shows/${showId}/group-recommendations`).send(body);

/** Sets seats (by label) to a state for the show. Holds are real `seat_holds` rows. */
async function setSeats(
  labels: string[],
  state: 'BLOCKED' | 'BOOKED' | 'HELD_ACTIVE' | 'HELD_EXPIRED' | 'AVAILABLE',
) {
  if (state === 'HELD_ACTIVE' || state === 'HELD_EXPIRED') {
    const { rows } = await sql.query<{ seat_id: string }>(
      `SELECT ss.seat_id FROM show_seats ss JOIN seats st ON st.id = ss.seat_id
       WHERE ss.show_id = $1 AND st.display_label = ANY($2)`,
      [ids.show, labels],
    );
    await holdSeatsDirectly(
      sql,
      ids.show!,
      rows.map((r) => r.seat_id),
      { expired: state === 'HELD_EXPIRED' },
    );
    return;
  }
  const assignments = {
    BLOCKED: `status = 'BLOCKED', hold_id = NULL, held_until = NULL, booking_id = NULL`,
    BOOKED: `status = 'BOOKED', booking_id = '${bookingId}', hold_id = NULL, held_until = NULL`,
    AVAILABLE: `status = 'AVAILABLE', hold_id = NULL, held_until = NULL, booking_id = NULL`,
  }[state];
  await sql.query(
    `UPDATE show_seats ss SET ${assignments} FROM seats st
     WHERE ss.show_id = $1 AND ss.seat_id = st.id AND st.display_label = ANY($2)`,
    [ids.show, labels],
  );
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  const admin = adminApi(
    app,
    await userWithRole(app, db.url, 'admin@example.com', 'PLATFORM_ADMIN'),
  );
  const city = await admin.create('/cities', {
    name: 'Pune',
    region: 'MH',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });
  const venue = await admin.create('/venues', {
    cityId: city,
    name: 'Galaxy',
    addressLine1: 'Road',
    postalCode: '411001',
    currency: 'INR',
    status: 'ACTIVE',
  });
  const hall = await admin.create(`/venues/${venue}/halls`, { name: 'Audi 1', formats: ['2D'] });
  ids.regular = await admin.create(`/venues/${venue}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  ids.premium = await admin.create(`/venues/${venue}/seat-categories`, {
    code: 'PREMIUM',
    name: 'Premium',
    colorHex: '#B4485F',
  });
  await publishSimpleLayout(admin, hall, ['REGULAR', 'PREMIUM']); // rows A–D: 4 regular | 8 premium | 4 regular
  const movie = await admin.create('/events', {
    title: 'Film',
    synopsis: 'S.',
    durationMinutes: 100,
    language: 'English',
    status: 'PUBLISHED',
  });
  const prices = [
    { categoryId: ids.regular, amountMinor: 20000 },
    { categoryId: ids.premium, amountMinor: 35000 },
  ];
  const start = (time: string) => `${localDate('Asia/Kolkata', 3)}T${time}:00+05:30`;
  ids.show = await admin.create('/shows', {
    eventId: movie,
    hallId: hall,
    startsAt: start('14:00'),
    format: '2D',
    prices,
  });
  await admin.post(`/shows/${ids.show}/open-sales`).expect(200);
  ids.cancelled = await admin.create('/shows', {
    eventId: movie,
    hallId: hall,
    startsAt: start('18:00'),
    format: '2D',
    prices,
  });
  await admin.post(`/shows/${ids.cancelled}/open-sales`).expect(200);
  await admin.post(`/shows/${ids.cancelled}/cancel`).expect(200);
  bookingId = await insertBookingRow(sql, ids.show);
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  await resetHolds(sql, ids.show!);
  await sql.query(
    `UPDATE show_seats SET status = 'AVAILABLE', hold_id = NULL, held_until = NULL, booking_id = NULL WHERE show_id = $1`,
    [ids.show],
  );
});

describe('POST /shows/{id}/group-recommendations', () => {
  it('returns ranked side-by-side options with prices in the theatre currency', async () => {
    await sql.query('UPDATE shows SET availability_version = 12 WHERE id = $1', [ids.show]);
    const res = await ask({ groupSize: 4 }).expect(200);
    const body = groupRecommendationResponseSchema.parse(res.body);
    expect(body.availabilityVersion).toBe(12);
    expect(body.fallbackUsed).toBe(false);
    expect(body.recommendations).toHaveLength(5);
    for (const rec of body.recommendations) {
      expect(rec.kind).toBe('CONTIGUOUS');
      expect(rec.seatIds).toHaveLength(4);
      expect(rec.total.currency).toBe('INR');
    }
    expect(body.recommendations.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('never suggests booked or currently held seats, but does reuse expired holds', async () => {
    // Leave only row C's middle block free, with C9 booked and C10 held until later.
    const everythingElse = ['A', 'B', 'D'].flatMap((row) =>
      Array.from({ length: 16 }, (_, i) => `${row}${i + 1}`),
    );
    await setSeats(
      [...everythingElse, 'C1', 'C2', 'C3', 'C4', 'C13', 'C14', 'C15', 'C16'],
      'BLOCKED',
    );
    await setSeats(['C9'], 'BOOKED');
    await setSeats(['C10'], 'HELD_ACTIVE');
    await setSeats(['C5'], 'HELD_EXPIRED');

    const body = groupRecommendationResponseSchema.parse(
      (await ask({ groupSize: 4, allowSplit: false }).expect(200)).body,
    );
    const offered = new Set(body.recommendations.flatMap((r) => r.labels));
    expect(offered.has('C9')).toBe(false);
    expect(offered.has('C10')).toBe(false);
    expect(body.recommendations.map((r) => r.labels)).toEqual([['C5', 'C6', 'C7', 'C8']]);
  });

  it('suggests one row behind the other when no row has room', async () => {
    const all = ['A', 'B', 'C', 'D'].flatMap((row) =>
      Array.from({ length: 16 }, (_, i) => `${row}${i + 1}`),
    );
    await setSeats(
      all.filter((l) => !['B8', 'B9', 'C8', 'C9'].includes(l)),
      'BLOCKED',
    );
    const body = groupRecommendationResponseSchema.parse(
      (await ask({ groupSize: 4 }).expect(200)).body,
    );
    expect(body.fallbackUsed).toBe(true);
    expect(body.recommendations[0]).toMatchObject({
      kind: 'SPLIT',
      labels: ['B8', 'B9', 'C8', 'C9'],
    });
    expect(body.recommendations[0]!.blocks.map((b) => b.rowLabel)).toEqual(['B', 'C']);

    const strict = groupRecommendationResponseSchema.parse(
      (await ask({ groupSize: 4, allowSplit: false }).expect(200)).body,
    );
    expect(strict.recommendations).toEqual([]);
  });

  it('applies category and price limits', async () => {
    const premiumOnly = groupRecommendationResponseSchema.parse(
      (await ask({ groupSize: 3, categoryIds: [ids.premium] }).expect(200)).body,
    );
    expect(premiumOnly.recommendations.every((r) => r.total.amountMinor === 3 * 35000)).toBe(true);
    const budget = groupRecommendationResponseSchema.parse(
      (await ask({ groupSize: 3, maxPricePerSeatMinor: 25000 }).expect(200)).body,
    );
    expect(budget.recommendations.length).toBeGreaterThan(0);
    expect(budget.recommendations.every((r) => r.total.amountMinor === 3 * 20000)).toBe(true);
  });

  it('validates the request', async () => {
    expect((await ask({ groupSize: 11 })).body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: [{ path: 'groupSize' }],
    });
    expect((await ask({ groupSize: 2, wheelchairSpaces: 3 })).body).toMatchObject({
      fields: [{ path: 'wheelchairSpaces' }],
    });
    expect((await ask({ groupSize: 2, preference: 'CHEAPEST' })).status).toBe(400);
  });

  it('refuses shows that are not on sale and unknown shows', async () => {
    const cancelled = await ask({ groupSize: 2 }, ids.cancelled);
    expect(cancelled.status).toBe(410);
    expect(cancelled.body).toMatchObject({ code: 'SHOW_NOT_ON_SALE' });
    await ask({ groupSize: 2 }, FAKE_ID).expect(404);
    await ask({ groupSize: 2 }, 'nope').expect(404);
  });
});
