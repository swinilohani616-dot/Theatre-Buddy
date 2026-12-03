import type { INestApplication } from '@nestjs/common';
import { pageSchema, venueSummarySchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../database/seed.js';
import { bootApp, PASSWORD } from '../helpers/app.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

describe('demo seed', () => {
  it('loads a bookable catalog and is idempotent', async () => {
    const first = await runSeed(db.url, PASSWORD);
    expect(first).toMatchObject({ users: 3, cities: 2, venues: 4, halls: 8, movies: 6 });
    expect(first.showsCreated).toBeGreaterThan(150);

    const second = await runSeed(db.url, PASSWORD);
    expect(second.showsCreated).toBe(0);

    const client = new pg.Client({ connectionString: db.url });
    await client.connect();
    const { rows } = await client.query<{ shows: number; unpriced: number; past: number }>(`
      SELECT count(*)::int AS shows,
             count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM show_category_prices p WHERE p.show_id = s.id))::int AS unpriced,
             count(*) FILTER (WHERE s.starts_at <= now())::int AS past
      FROM shows s`);
    await client.end();
    expect(rows[0]).toEqual({ shows: first.showsCreated, unpriced: 0, past: 0 });
  });

  it('is visible through discovery and its accounts can sign in', async () => {
    app = await bootApp(db.url);
    const res = await request(app.getHttpServer()).get('/api/v1/venues').expect(200);
    const venues = pageSchema(venueSummarySchema).parse(res.body).items;
    expect(venues.map((v) => v.name)).toEqual(
      expect.arrayContaining([
        'Galaxy Central',
        'Orbit Screens',
        'Lakeside Cinemas',
        'The Lantern Theatre',
      ]),
    );
    expect(venues.every((v) => v.priceFrom !== null)).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@theatrebuddy.test', password: PASSWORD })
      .expect(200);
  });
});
