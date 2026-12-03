import type { INestApplication } from '@nestjs/common';
import { layoutSchema, seatMapSchema, showDetailSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp } from '../helpers/app.js';
import {
  adminApi,
  localDate,
  publishSimpleLayout,
  signIn,
  simpleSpec,
  userWithRole,
} from '../helpers/catalog-fixtures.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let admin: ReturnType<typeof adminApi>;
const ids: Record<string, string> = {};
const get = (path: string) => request(app.getHttpServer()).get(`/api/v1${path}`);
const day = () => localDate('Asia/Kolkata', 3);

async function pgCode(query: Promise<unknown>): Promise<string | undefined> {
  try {
    await query;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  admin = adminApi(app, await userWithRole(app, db.url, 'admin@example.com', 'PLATFORM_ADMIN'));

  ids.city = await admin.create('/cities', {
    name: 'Pune',
    region: 'MH',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });
  const venue = (name: string) =>
    admin.create('/venues', {
      cityId: ids.city,
      name,
      addressLine1: 'Road',
      postalCode: '411001',
      currency: 'INR',
      status: 'ACTIVE',
    });
  ids.venue = await venue('Galaxy Central');
  ids.otherVenue = await venue('Orbit Screens');
  ids.hall = await admin.create(`/venues/${ids.venue}/halls`, { name: 'Audi 1', formats: ['2D'] });
  ids.bareHall = await admin.create(`/venues/${ids.venue}/halls`, {
    name: 'Audi 2',
    formats: ['2D'],
  });
  ids.regular = await admin.create(`/venues/${ids.venue}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  ids.premium = await admin.create(`/venues/${ids.venue}/seat-categories`, {
    code: 'PREMIUM',
    name: 'Premium',
    colorHex: '#B4485F',
  });
  // A category the layout does not use: it must not be required to open sales.
  await admin.create(`/venues/${ids.venue}/seat-categories`, {
    code: 'RECLINER',
    name: 'Recliner',
    colorHex: '#4FA8A0',
  });
  await admin.create(`/venues/${ids.otherVenue}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  ids.movie = await admin.create('/events', {
    title: 'The Midnight Projector',
    synopsis: 'A reel.',
    durationMinutes: 120,
    language: 'English',
    status: 'PUBLISHED',
  });
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('creating layouts', () => {
  it('rejects impossible geometry with a list of issues', async () => {
    // Rows are 16 × 0.55 + 2 × 1.2 = 11.2 m wide; the 10 m screen fits a 10.5 m hall, the rows do not.
    const tooWide = { ...simpleSpec(), hall: { widthM: 10.5, depthM: 14, heightM: 8 } };
    const res = await admin.post(`/halls/${ids.hall}/layouts`, { spec: tooWide });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'LAYOUT_INVALID' });
    const issues = (res.body as { meta: { issues: { code: string }[] } }).meta.issues;
    expect(issues.map((i) => i.code)).toContain('OUT_OF_BOUNDS');
  });

  it("rejects categories the theatre doesn't have", async () => {
    const res = await admin.post(`/halls/${ids.hall}/layouts`, {
      spec: simpleSpec(['REGULAR', 'BALCONY']),
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('UNKNOWN_CATEGORY');
  });

  it('validates the spec shape itself', async () => {
    const res = await admin.post(`/halls/${ids.hall}/layouts`, {
      spec: { ...simpleSpec(), sections: [] },
    });
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('stores numbered drafts that are private until published', async () => {
    const first = await admin
      .post(`/halls/${ids.hall}/layouts`, { spec: simpleSpec(['REGULAR', 'PREMIUM'], [1]) })
      .expect(201);
    expect(first.body).toMatchObject({ version: 1, seatCount: 64 });
    ids.layout1 = (first.body as { id: string }).id;

    await get(`/layouts/${ids.layout1}`).expect(404); // drafts are not public
    const preview = await admin.post(`/layouts/${ids.layout1}/publish`).expect(200);
    expect(preview.body).toEqual({ id: ids.layout1 });
  });

  it('serves published layouts with coordinates, view metrics and long-lived caching', async () => {
    const res = await get(`/layouts/${ids.layout1}`).expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const layout = layoutSchema.parse(res.body);
    expect(layout.seats).toHaveLength(64);
    expect(layout.rows.map((r) => r.label)).toEqual(['A', 'B', 'C', 'D']);
    expect(layout.categories.map((c) => c.code).sort()).toEqual(['PREMIUM', 'REGULAR']);
    const a1 = layout.seats.find((s) => s.label === 'A1')!;
    expect(a1).toMatchObject({ sellable: false, segment: 0, indexInRow: 0 });
    expect(a1.position.x).toBeLessThan(0);
    const d8 = layout.seats.find((s) => s.label === 'D8')!;
    expect(d8.viewMetrics.obstruction).toBe(0);
    expect(d8.viewScore).toBeGreaterThan(a1.viewScore);
    expect(layout.geometryHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses to publish twice and lets only the venue manager publish', async () => {
    const again = await admin.post(`/layouts/${ids.layout1}/publish`);
    expect(again.body).toMatchObject({ code: 'LAYOUT_NOT_EDITABLE' });

    await userWithRole(app, db.url, 'other-manager@example.com', 'CUSTOMER');
    await admin
      .post(`/venues/${ids.otherVenue}/staff`, {
        email: 'other-manager@example.com',
        role: 'VENUE_MANAGER',
      })
      .expect(201);
    const outsider = adminApi(app, await signIn(app, 'other-manager@example.com'));
    await outsider.post(`/halls/${ids.hall}/layouts`, { spec: simpleSpec() }).expect(403);
  });
});

describe('published layouts are immutable', () => {
  it('rejects changes to seats, rows and geometry at the database level', async () => {
    const OBJECT_NOT_IN_PREREQUISITE_STATE = '55000';
    expect(
      await pgCode(sql.query('UPDATE seats SET x_m = x_m + 1 WHERE layout_id = $1', [ids.layout1])),
    ).toBe(OBJECT_NOT_IN_PREREQUISITE_STATE);
    expect(
      await pgCode(sql.query('DELETE FROM layout_rows WHERE layout_id = $1', [ids.layout1])),
    ).toBe(OBJECT_NOT_IN_PREREQUISITE_STATE);
    expect(
      await pgCode(sql.query(`UPDATE hall_layouts SET width_m = 99 WHERE id = $1`, [ids.layout1])),
    ).toBe(OBJECT_NOT_IN_PREREQUISITE_STATE);
    expect(
      await pgCode(
        sql.query(`UPDATE hall_layouts SET status = 'DRAFT' WHERE id = $1`, [ids.layout1]),
      ),
    ).toBe(OBJECT_NOT_IN_PREREQUISITE_STATE);
  });
});

describe('shows and seat inventory', () => {
  it('requires a published layout to open sales', async () => {
    const show = await admin.create('/shows', {
      eventId: ids.movie,
      hallId: ids.bareHall,
      startsAt: `${day()}T10:00:00+05:30`,
      format: '2D',
      prices: [{ categoryId: ids.regular, amountMinor: 20000 }],
    });
    const res = await admin.post(`/shows/${show}/open-sales`);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'LAYOUT_REQUIRED' });
  });

  it('prices only the categories the layout uses, and creates one seat row per sellable seat', async () => {
    ids.show = await admin.create('/shows', {
      eventId: ids.movie,
      hallId: ids.hall,
      startsAt: `${day()}T14:00:00+05:30`,
      format: '2D',
    });
    const missing = await admin.post(`/shows/${ids.show}/open-sales`);
    expect(
      (missing.body as { meta: { missingCategoryIds: string[] } }).meta.missingCategoryIds.sort(),
    ).toEqual([ids.regular, ids.premium].sort());
    await admin
      .put(`/shows/${ids.show}/prices`, {
        prices: [
          { categoryId: ids.regular, amountMinor: 20000 },
          { categoryId: ids.premium, amountMinor: 30000 },
        ],
      })
      .expect(200);
    await admin.post(`/shows/${ids.show}/open-sales`).expect(200); // RECLINER unpriced is fine

    const { rows } = await sql.query<{ n: number; layout_id: string }>(
      `SELECT count(*)::int AS n, (SELECT layout_id FROM shows WHERE id = $1) AS layout_id
       FROM show_seats WHERE show_id = $1`,
      [ids.show],
    );
    expect(rows[0]).toEqual({ n: 63, layout_id: ids.layout1 }); // 64 seats minus unsellable A1

    const detail = showDetailSchema.parse((await get(`/shows/${ids.show}`).expect(200)).body);
    expect(detail.layoutId).toBe(ids.layout1);
  });

  it('keeps existing shows on their layout when a new version is published', async () => {
    const v2 = await publishSimpleLayout(admin, ids.hall!, ['REGULAR', 'PREMIUM']);
    const { rows } = await sql.query<{ status: string }>(
      'SELECT status FROM hall_layouts WHERE id = $1',
      [ids.layout1],
    );
    expect(rows[0]?.status).toBe('ARCHIVED');
    const show = showDetailSchema.parse((await get(`/shows/${ids.show}`).expect(200)).body);
    expect(show.layoutId).toBe(ids.layout1);
    expect(v2).not.toBe(ids.layout1);
    await get(`/layouts/${ids.layout1}`).expect(200); // archived layouts stay readable for their shows
  });
});

describe('GET /shows/{id}/seat-map', () => {
  it('reports compact live states, treating expired holds as available', async () => {
    const seatId = async (label: string) =>
      (
        await sql.query<{ id: string }>(
          'SELECT id FROM seats WHERE layout_id = $1 AND display_label = $2',
          [ids.layout1, label],
        )
      ).rows[0]!.id;
    const [b1, b2, b3, b4] = await Promise.all(['B1', 'B2', 'B3', 'B4'].map(seatId));
    const fakeId = '01900000-0000-7000-8000-000000000001';
    await sql.query(
      `UPDATE show_seats SET status = 'BLOCKED' WHERE show_id = $1 AND seat_id = $2`,
      [ids.show, b1],
    );
    await sql.query(
      `UPDATE show_seats SET status = 'HELD', hold_id = $3, held_until = now() + interval '5 minutes' WHERE show_id = $1 AND seat_id = $2`,
      [ids.show, b2, fakeId],
    );
    await sql.query(
      `UPDATE show_seats SET status = 'HELD', hold_id = $3, held_until = now() - interval '1 second' WHERE show_id = $1 AND seat_id = $2`,
      [ids.show, b3, fakeId],
    );
    await sql.query(
      `UPDATE show_seats SET status = 'BOOKED', booking_id = $3 WHERE show_id = $1 AND seat_id = $2`,
      [ids.show, b4, fakeId],
    );
    await sql.query('UPDATE shows SET availability_version = 7 WHERE id = $1', [ids.show]);

    const res = await get(`/shows/${ids.show}/seat-map`).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const map = seatMapSchema.parse(res.body);
    const states = new Map(map.seats);
    expect([states.get(b1!), states.get(b2!), states.get(b3!), states.get(b4!)]).toEqual([
      'X',
      'H',
      'A',
      'B',
    ]);
    expect(map).toMatchObject({ layoutId: ids.layout1, version: 7 });
    expect(map.seats).toHaveLength(63);
  });

  it('refuses impossible seat states', async () => {
    const CHECK_VIOLATION = '23514';
    expect(
      await pgCode(
        sql.query(
          `UPDATE show_seats SET status = 'HELD' WHERE show_id = $1 AND status = 'AVAILABLE'`,
          [ids.show],
        ),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await pgCode(
        sql.query(
          `UPDATE show_seats SET status = 'BOOKED' WHERE show_id = $1 AND status = 'AVAILABLE'`,
          [ids.show],
        ),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('is not available for shows that are not on sale yet', async () => {
    const scheduled = await admin.create('/shows', {
      eventId: ids.movie,
      hallId: ids.hall,
      startsAt: `${day()}T20:00:00+05:30`,
      format: '2D',
    });
    await get(`/shows/${scheduled}/seat-map`).expect(404);
    await get('/shows/not-a-uuid/seat-map').expect(404);
  });
});
