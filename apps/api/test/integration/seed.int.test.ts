import type { INestApplication } from '@nestjs/common';
import { citySchema, pageSchema, venueSummarySchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadSnapshot } from '../../database/catalog/snapshot.js';
import { runSeed } from '../../database/seed.js';
import { BENGALURU_VENUES } from '../../database/seeds/bengaluru-venues.js';
import { bootApp, PASSWORD } from '../helpers/app.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
const snapshot = loadSnapshot();
const HALLS = BENGALURU_VENUES.reduce((n, v) => n + v.halls.length, 0);

async function query<T extends pg.QueryResultRow>(sql: string): Promise<T[]> {
  const client = new pg.Client({ connectionString: db.url });
  await client.connect();
  try {
    return (await client.query<T>(sql)).rows;
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

describe('Bengaluru catalog seed', () => {
  it('loads a bookable catalog and is idempotent', { timeout: 180_000 }, async () => {
    const first = await runSeed(db.url, PASSWORD);
    expect(first).toMatchObject({
      users: 3,
      cities: 1,
      venues: 10,
      halls: HALLS,
      movies: 13,
      layoutsCreated: HALLS,
    });
    expect(HALLS).toBe(20);
    // 20 halls × 7 days × 4–5 shows, less today's shows that already started.
    expect(first.showsCreated).toBeGreaterThan(450);

    const second = await runSeed(db.url, PASSWORD);
    expect(second).toMatchObject({ showsCreated: 0, layoutsCreated: 0 });

    const [counts] = await query<{ shows: number; unpriced: number; past: number }>(`
      SELECT count(*)::int AS shows,
             count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM show_category_prices p WHERE p.show_id = s.id))::int AS unpriced,
             count(*) FILTER (WHERE s.starts_at <= now())::int AS past
      FROM shows s`);
    expect(counts).toEqual({ shows: first.showsCreated, unpriced: 0, past: 0 });

    expect(await query(`SELECT slug, name FROM cities`)).toEqual([
      { slug: 'bengaluru', name: 'Bengaluru' },
    ]);
    const venues = await query<{ slug: string; latitude: number }>(
      `SELECT slug, latitude FROM venues ORDER BY slug`,
    );
    expect(venues.map((v) => v.slug)).toEqual(BENGALURU_VENUES.map((v) => v.cinemaId).sort());

    const [inventory] = await query<{
      without_layout: number;
      without_seats: number;
      blocked: number;
    }>(`
      SELECT count(*) FILTER (WHERE s.layout_id IS NULL)::int AS without_layout,
             count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM show_seats ss WHERE ss.show_id = s.id))::int AS without_seats,
             (SELECT count(*)::int FROM show_seats WHERE status = 'BLOCKED') AS blocked
      FROM shows s`);
    expect(inventory).toMatchObject({ without_layout: 0, without_seats: 0 });
    expect(inventory!.blocked).toBeGreaterThan(0);

    // Every seat class a show's layout sells has a price, and no unused class is priced.
    const [pricing] = await query<{ unpriced: number; unused: number }>(`
      SELECT
        (SELECT count(*)::int FROM shows s JOIN seats st ON st.layout_id = s.layout_id AND st.is_sellable
          WHERE NOT EXISTS (SELECT 1 FROM show_category_prices p WHERE p.show_id = s.id AND p.category_id = st.category_id)) AS unpriced,
        (SELECT count(*)::int FROM show_category_prices p JOIN shows s ON s.id = p.show_id
          WHERE NOT EXISTS (SELECT 1 FROM seats st WHERE st.layout_id = s.layout_id AND st.category_id = p.category_id)) AS unused`);
    expect(pricing).toEqual({ unpriced: 0, unused: 0 });

    // No two shows overlap in a hall (start → end + 15 min cleaning), and each starts ≥ 20 min
    // after the previous one ends.
    const [spacing] = await query<{ overlaps: number; tight: number }>(`
      SELECT
        (SELECT count(*)::int FROM shows a JOIN shows b ON a.hall_id = b.hall_id AND a.id < b.id
          AND show_hall_occupancy(a.starts_at, a.ends_at) && show_hall_occupancy(b.starts_at, b.ends_at)) AS overlaps,
        (SELECT count(*)::int FROM (
          SELECT starts_at - lag(ends_at) OVER (PARTITION BY hall_id ORDER BY starts_at) AS gap FROM shows
        ) g WHERE g.gap < interval '20 minutes') AS tight`);
    expect(spacing).toEqual({ overlaps: 0, tight: 0 });

    // Formats: each show uses a format both its hall and its film support.
    const formats = await query<{ slug: string; format: string; hall_formats: string[] }>(`
      SELECT DISTINCT e.slug, s.format::text AS format, h.formats::text[] AS hall_formats
      FROM shows s JOIN events e ON e.id = s.event_id JOIN halls h ON h.id = s.hall_id`);
    for (const row of formats) {
      expect(row.hall_formats).toContain(row.format);
      const film = snapshot.films.find((f) => f.slug === row.slug)!;
      expect(film.showFormats).toContain(row.format);
    }
    expect(new Set(formats.map((f) => f.format))).toEqual(new Set(['2D', '3D', 'IMAX', '4DX']));

    // Local start times stay inside the researched window.
    const [window] = await query<{ earliest: string; latest: string }>(`
      SELECT min((starts_at AT TIME ZONE 'Asia/Kolkata')::time)::text AS earliest,
             max((starts_at AT TIME ZONE 'Asia/Kolkata')::time)::text AS latest FROM shows`);
    expect(window!.earliest >= '08:10:00').toBe(true);
    expect(window!.latest <= '22:30:00').toBe(true);

    // The manager runs one real cinema.
    expect(
      await query(`
        SELECT v.slug FROM venue_staff_roles r JOIN venues v ON v.id = r.venue_id
        JOIN users u ON u.id = r.user_id WHERE u.email = 'manager@theatrebuddy.test'`),
    ).toEqual([{ slug: 'pvr-nexus-koramangala' }]);
  });

  it('is visible through discovery and its accounts can sign in', async () => {
    app = await bootApp(db.url);
    const server = app.getHttpServer();
    const cities = (await request(server).get('/api/v1/cities').expect(200)).body as unknown[];
    expect(cities.map((c) => citySchema.parse(c).name)).toEqual(['Bengaluru']);

    const res = await request(server).get('/api/v1/venues').expect(200);
    const venues = pageSchema(venueSummarySchema).parse(res.body).items;
    expect(venues.map((v) => v.name).sort()).toEqual(snapshot.cinemas.map((c) => c.name).sort());
    expect(venues.every((v) => v.priceFrom !== null && v.city.name === 'Bengaluru')).toBe(true);

    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@theatrebuddy.test', password: PASSWORD })
      .expect(200);
  });
});
