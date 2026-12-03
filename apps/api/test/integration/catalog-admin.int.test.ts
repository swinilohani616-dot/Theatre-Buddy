import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp } from '../helpers/app.js';
import {
  adminApi,
  localDate,
  publishSimpleLayout,
  signIn,
  userWithRole,
} from '../helpers/catalog-fixtures.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let admin: ReturnType<typeof adminApi>;
let customerToken: string;

const ids: Record<string, string> = {};
const day = () => localDate('Asia/Kolkata', 5);

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  admin = adminApi(app, await userWithRole(app, db.url, 'admin@example.com', 'PLATFORM_ADMIN'));
  customerToken = await userWithRole(app, db.url, 'customer@example.com', 'CUSTOMER');

  ids.pune = await admin.create('/cities', {
    name: 'Pune',
    region: 'Maharashtra',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });
  const venue = (name: string) => ({
    cityId: ids.pune,
    name,
    addressLine1: '1 Test Road',
    postalCode: '411001',
    currency: 'INR',
    status: 'ACTIVE',
  });
  ids.venueA = await admin.create('/venues', venue('Galaxy Central'));
  ids.venueB = await admin.create('/venues', venue('Orbit Screens'));
  ids.hallA = await admin.create(`/venues/${ids.venueA}/halls`, {
    name: 'Audi 1',
    formats: ['2D', 'IMAX'],
  });
  ids.hallB = await admin.create(`/venues/${ids.venueB}/halls`, {
    name: 'Audi 1',
    formats: ['2D'],
  });
  ids.regularA = await admin.create(`/venues/${ids.venueA}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  ids.premiumA = await admin.create(`/venues/${ids.venueA}/seat-categories`, {
    code: 'PREMIUM',
    name: 'Premium',
    colorHex: '#B4485F',
  });
  ids.regularB = await admin.create(`/venues/${ids.venueB}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  await publishSimpleLayout(admin, ids.hallA, ['REGULAR', 'PREMIUM']);
  await publishSimpleLayout(admin, ids.hallB, ['REGULAR']);
  ids.movie = await admin.create('/events', {
    title: 'The Midnight Projector',
    synopsis: 'A projectionist finds a reel that plays tomorrow.',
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

describe('authorization', () => {
  it('rejects anonymous callers and customers', async () => {
    const body = { name: 'X', region: 'Y', countryCode: 'IN', timezone: 'Asia/Kolkata' };
    await request(app.getHttpServer()).post('/api/v1/admin/cities').send(body).expect(401);
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/cities')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(body)
      .expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('limits a theatre manager to their own theatre', async () => {
    await userWithRole(app, db.url, 'manager@example.com', 'CUSTOMER');
    await admin
      .post(`/venues/${ids.venueA}/staff`, { email: 'manager@example.com', role: 'VENUE_MANAGER' })
      .expect(201);
    // The grant promotes the account to STAFF; a fresh token carries the new role.
    const manager = adminApi(app, await signIn(app, 'manager@example.com'));

    await manager
      .post(`/venues/${ids.venueA}/halls`, { name: 'Audi 2', formats: ['2D'] })
      .expect(201);
    await manager
      .post(`/venues/${ids.venueB}/halls`, { name: 'Audi 9', formats: ['2D'] })
      .expect(403);
    await manager.patch(`/venues/${ids.venueB}`, { name: 'Hijacked' }).expect(403);
    await manager.patch(`/venues/${ids.venueA}`, { description: 'Our home.' }).expect(200);
    await manager
      .post('/cities', { name: 'Z', region: 'Z', countryCode: 'IN', timezone: 'Asia/Kolkata' })
      .expect(403);
    await manager
      .post('/events', { title: 'X', synopsis: 'X', durationMinutes: 90, language: 'English' })
      .expect(403);
  });

  it('returns 404 for malformed ids in the URL', async () => {
    await admin.patch('/venues/not-a-uuid', { name: 'X' }).expect(404);
  });
});

describe('uniqueness and validation', () => {
  it('derives slugs and rejects duplicates with field-level errors', async () => {
    const dup = await admin.post('/venues', {
      cityId: ids.pune,
      name: 'Galaxy Central',
      addressLine1: 'Elsewhere',
      postalCode: '411002',
      currency: 'INR',
    });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ code: 'SLUG_TAKEN', fields: [{ path: 'slug' }] });

    const hall = await admin.post(`/venues/${ids.venueA}/halls`, {
      name: 'Audi 1',
      formats: ['2D'],
    });
    expect(hall.body).toMatchObject({ code: 'NAME_TAKEN', fields: [{ path: 'name' }] });

    const category = await admin.post(`/venues/${ids.venueA}/seat-categories`, {
      code: 'REGULAR',
      name: 'Again',
      colorHex: '#000000',
    });
    expect(category.body).toMatchObject({ code: 'NAME_TAKEN', fields: [{ path: 'code' }] });
  });

  it('defaults a theatre to its city time zone', async () => {
    const { rows } = await sql.query<{ timezone: string; slug: string }>(
      'SELECT timezone, slug FROM venues WHERE id = $1',
      [ids.venueA],
    );
    expect(rows[0]).toEqual({ timezone: 'Asia/Kolkata', slug: 'galaxy-central-pune' });
  });
});

describe('show scheduling', () => {
  const at = (time: string) => `${day()}T${time}:00+05:30`;

  it('validates format and start time against the hall', async () => {
    const wrongFormat = await admin.post('/shows', {
      eventId: ids.movie,
      hallId: ids.hallB,
      startsAt: at('10:00'),
      format: 'IMAX',
    });
    expect(wrongFormat.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: [{ path: 'format' }],
    });
    const past = await admin.post('/shows', {
      eventId: ids.movie,
      hallId: ids.hallA,
      startsAt: '2020-01-01T10:00:00Z',
      format: '2D',
    });
    expect(past.body).toMatchObject({ code: 'VALIDATION_FAILED', fields: [{ path: 'startsAt' }] });
  });

  it('computes the end time and blocks overlapping shows including the 15-minute turnaround', async () => {
    ids.show = await admin.create('/shows', {
      eventId: ids.movie,
      hallId: ids.hallA,
      startsAt: at('14:00'),
      format: '2D',
    });
    const { rows } = await sql.query<{ minutes: number }>(
      'SELECT extract(epoch FROM ends_at - starts_at)::int / 60 AS minutes FROM shows WHERE id = $1',
      [ids.show],
    );
    expect(rows[0]?.minutes).toBe(120);

    // Ends 16:00; 16:10 falls inside the turnaround.
    const overlap = await admin.post('/shows', {
      eventId: ids.movie,
      hallId: ids.hallA,
      startsAt: at('16:10'),
      format: '2D',
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body).toMatchObject({ code: 'HALL_OVERLAP', fields: [{ path: 'startsAt' }] });

    await admin
      .post('/shows', {
        eventId: ids.movie,
        hallId: ids.hallA,
        startsAt: at('16:15'),
        format: '2D',
      })
      .expect(201);
    // Same time in a different hall is fine.
    await admin
      .post('/shows', {
        eventId: ids.movie,
        hallId: ids.hallB,
        startsAt: at('14:00'),
        format: '2D',
      })
      .expect(201);
  });

  it('lets exactly one of two simultaneous overlapping schedules win', async () => {
    const body = { eventId: ids.movie, hallId: ids.hallB, startsAt: at('20:00'), format: '2D' };
    const results = await Promise.all([
      admin.post('/shows', body),
      admin.post('/shows', { ...body, startsAt: at('20:30') }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('frees the slot when a show is cancelled', async () => {
    const id = await admin.create('/shows', {
      eventId: ids.movie,
      hallId: ids.hallA,
      startsAt: at('22:00'),
      format: '2D',
    });
    await admin.post(`/shows/${id}/cancel`).expect(200);
    await admin
      .post('/shows', {
        eventId: ids.movie,
        hallId: ids.hallA,
        startsAt: at('22:00'),
        format: '2D',
      })
      .expect(201);
  });
});

describe('prices and opening sales', () => {
  it('refuses to open sales until every seat category has a price', async () => {
    const res = await admin.post(`/shows/${ids.show}/open-sales`);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'PRICES_INCOMPLETE' });
    expect(
      (res.body as { meta: { missingCategoryIds: string[] } }).meta.missingCategoryIds.sort(),
    ).toEqual([ids.regularA, ids.premiumA].sort());
  });

  it('rejects categories from another theatre', async () => {
    const res = await admin.put(`/shows/${ids.show}/prices`, {
      prices: [{ categoryId: ids.regularB, amountMinor: 100 }],
    });
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', fields: [{ path: 'prices' }] });
  });

  it('opens sales once priced, then locks times and refuses a second opening', async () => {
    await admin
      .put(`/shows/${ids.show}/prices`, {
        prices: [
          { categoryId: ids.regularA, amountMinor: 25000 },
          { categoryId: ids.premiumA, amountMinor: 40000 },
        ],
      })
      .expect(200);
    await admin.post(`/shows/${ids.show}/open-sales`).expect(200);
    const again = await admin.post(`/shows/${ids.show}/open-sales`);
    expect(again.body).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    const edit = await admin.patch(`/shows/${ids.show}`, { format: 'IMAX' });
    expect(edit.body).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });

    const { rows } = await sql.query<{ currency: string }>(
      'SELECT DISTINCT currency FROM show_category_prices WHERE show_id = $1',
      [ids.show],
    );
    expect(rows).toEqual([{ currency: 'INR' }]);
  });

  it('requires a published movie', async () => {
    const draft = await admin.create('/events', {
      title: 'Draft Film',
      synopsis: 'Soon.',
      durationMinutes: 90,
      language: 'Hindi',
    });
    const show = await admin.create('/shows', {
      eventId: draft,
      hallId: ids.hallA,
      startsAt: `${localDate('Asia/Kolkata', 6)}T10:00:00+05:30`,
      format: '2D',
      prices: [
        { categoryId: ids.regularA, amountMinor: 100 },
        { categoryId: ids.premiumA, amountMinor: 200 },
      ],
    });
    const res = await admin.post(`/shows/${show}/open-sales`);
    expect(res.body).toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      detail: 'Publish the movie before opening sales.',
    });
  });
});

describe('audit trail', () => {
  it('records who made each change, in the same transaction', async () => {
    const { rows } = await sql.query<{ action: string; email: string }>(
      `SELECT a.action, u.email FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
       WHERE a.entity_id = $1 ORDER BY a.id`,
      [ids.show],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'show.create',
      'show.prices.set',
      'show.open_sales',
    ]);
    expect(new Set(rows.map((r) => r.email))).toEqual(new Set(['admin@example.com']));

    // A rejected change leaves no audit record.
    const before = await sql.query<{ n: number }>('SELECT count(*)::int AS n FROM audit_logs');
    await admin
      .post(`/venues/${ids.venueA}/halls`, { name: 'Audi 1', formats: ['2D'] })
      .expect(409);
    const after = await sql.query<{ n: number }>('SELECT count(*)::int AS n FROM audit_logs');
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });
});
