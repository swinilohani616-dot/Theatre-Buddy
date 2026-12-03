import type { INestApplication } from '@nestjs/common';
import {
  adminOverviewSchema,
  adminVenueDetailSchema,
  adminVenuePageSchema,
  layoutValidationReportSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, registerUser } from '../helpers/app.js';
import { simpleSpec, signIn, userWithRole } from '../helpers/catalog-fixtures.js';
import {
  bookSeatsDirectly,
  createOnSaleShow,
  holdSeatsDirectly,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

/**
 * Phase 8A: the authorization matrix for every endpoint the venue pages add or rely on,
 * audit completeness for the writes they use, and the overview numbers on a known fixture.
 *
 * Callers: anonymous, a customer, staff of another theatre (manager of B), box office staff
 * of theatre A (may look, may not change), the manager of A, and a platform admin.
 */

type Caller = 'anon' | 'customer' | 'otherStaff' | 'boxOffice' | 'manager' | 'admin';
const CALLERS: Caller[] = ['anon', 'customer', 'otherStaff', 'boxOffice', 'manager', 'admin'];

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let a: OnSaleShow;
let b: OnSaleShow;
const tokens = {} as Record<Exclude<Caller, 'anon'>, string>;

function call(caller: Caller, method: 'get' | 'post' | 'patch', path: string, body?: object) {
  const req = request(app.getHttpServer())[method](`/api/v1${path}`);
  if (caller !== 'anon') req.set('Authorization', `Bearer ${tokens[caller]}`);
  return body ? req.send(body) : req;
}

async function grant(admin: OnSaleShow['admin'], venueId: string, email: string, role: string) {
  await registerUser(app, email);
  const res = await admin.post(`/venues/${venueId}/staff`, { email, role });
  expect(res.status).toBe(201);
  return signIn(app, email);
}

/** Books seats as a paid, CONFIRMED booking confirmed `daysAgo` days ago. */
async function paidBooking(show: OnSaleShow, labels: string[], totalMinor: number, daysAgo = 0) {
  const id = await bookSeatsDirectly(
    sql,
    show.showId,
    labels.map((l) => show.seat(l)),
  );
  await sql.query(
    `UPDATE bookings SET subtotal_minor = $2, total_minor = $2,
       confirmed_at = now() - make_interval(days => $3) WHERE id = $1`,
    [id, totalMinor, daysAgo],
  );
  await sql.query(
    `INSERT INTO payments (booking_id, provider, amount_minor, currency, status, idempotency_key,
       succeeded_at)
     VALUES ($1, 'FAKE', $2, 'INR', 'SUCCEEDED', gen_random_uuid()::text, now())`,
    [id, totalMinor],
  );
  return id;
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  a = await createOnSaleShow(app, db.url);
  // The helper always creates a movie called "Film": free its slug for the second theatre.
  await sql.query(`UPDATE events SET slug = 'film-a' WHERE id = $1`, [a.movieId]);
  b = await createOnSaleShow(app, db.url);
  tokens.admin = await userWithRole(app, db.url, 'admin-8a@example.com', 'PLATFORM_ADMIN');
  tokens.customer = await userWithRole(app, db.url, 'customer-8a@example.com', 'CUSTOMER');
  tokens.manager = await grant(a.admin, a.venueId, 'manager-a@example.com', 'VENUE_MANAGER');
  tokens.boxOffice = await grant(a.admin, a.venueId, 'boxoffice-a@example.com', 'BOX_OFFICE');
  tokens.otherStaff = await grant(b.admin, b.venueId, 'manager-b@example.com', 'VENUE_MANAGER');

  // Both shows start "now", so they are today's shows in every time zone at test time.
  await sql.query(
    `UPDATE shows SET starts_at = now(), ends_at = now() + interval '2 hours' WHERE id = ANY($1)`,
    [[a.showId, b.showId]],
  );
  // Theatre A: 2 house seats blocked, 3 held, bookings today, 2 days ago and 10 days ago.
  await sql.query(
    `UPDATE show_seats SET status = 'BLOCKED' WHERE show_id = $1 AND seat_id = ANY($2)`,
    [a.showId, [a.seat('D1'), a.seat('D2')]],
  );
  await holdSeatsDirectly(sql, a.showId, [a.seat('C1'), a.seat('C2'), a.seat('C3')]);
  await paidBooking(a, ['B5', 'B6', 'B7', 'B8', 'B9'], 100_000, 0);
  await paidBooking(a, ['A5', 'A6'], 30_000, 2);
  await paidBooking(a, ['A9'], 12_000, 10);
  // Theatre B: one booking today.
  await paidBooking(b, ['B5', 'B6', 'B7', 'B8'], 50_000, 0);
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

/** Expected status per caller; `allowed` callers get `ok` (200 unless given). */
function expectations(allowed: Caller[], ok = 200): Record<Caller, number> {
  const result = {} as Record<Caller, number>;
  for (const caller of CALLERS) {
    // Signed out: 401. Signed in without the right role or theatre: 403.
    result[caller] = allowed.includes(caller) ? ok : caller === 'anon' ? 401 : 403;
  }
  return result;
}

const VIEWERS: Caller[] = ['boxOffice', 'manager', 'admin'];
const MANAGERS: Caller[] = ['manager', 'admin'];

describe('authorization matrix: Phase 8A read endpoints', () => {
  it('GET /admin/overview and /admin/venues: any staff or admin, scoped', async () => {
    for (const path of ['/admin/overview', '/admin/venues', '/admin/cities']) {
      const expected = expectations(['otherStaff', 'boxOffice', 'manager', 'admin']);
      for (const caller of CALLERS) {
        const res = await call(caller, 'get', path);
        expect({ caller, path, status: res.status }).toEqual({
          caller,
          path,
          status: expected[caller],
        });
      }
    }
  });

  it.each([
    ['GET /admin/venues/:id', () => `/admin/venues/${a.venueId}`],
    ['GET /admin/halls/:id', () => `/admin/halls/${a.hallId}`],
    ['GET /admin/halls/:id/layouts', () => `/admin/halls/${a.hallId}/layouts`],
    ['GET /admin/layouts/:id/spec', () => `/admin/layouts/${a.layoutId}/spec`],
  ])('%s: staff of the theatre and admins', async (_name, path) => {
    const expected = expectations(VIEWERS);
    for (const caller of CALLERS) {
      const res = await call(caller, 'get', path());
      expect({ caller, status: res.status }).toEqual({ caller, status: expected[caller] });
    }
  });

  it('POST /admin/halls/:id/layouts/validate: managers and admins', async () => {
    const expected = expectations(MANAGERS);
    for (const caller of CALLERS) {
      const res = await call(caller, 'post', `/admin/halls/${a.hallId}/layouts/validate`, {
        spec: simpleSpec(),
      });
      expect({ caller, status: res.status }).toEqual({ caller, status: expected[caller] });
    }
  });

  it('answers 404 for unknown theatres, halls and layouts', async () => {
    const missing = '019a0000-0000-7000-8000-00000000dead';
    for (const path of [
      `/admin/venues/${missing}`,
      `/admin/halls/${missing}`,
      `/admin/halls/${missing}/layouts`,
      `/admin/layouts/${missing}/spec`,
      '/admin/venues/not-a-uuid',
    ]) {
      expect((await call('admin', 'get', path)).status).toBe(404);
    }
  });
});

describe('authorization matrix: writes the venue pages rely on', () => {
  it('PATCH /admin/venues/:id: managers and admins', async () => {
    const expected = expectations(MANAGERS);
    for (const caller of CALLERS) {
      const res = await call(caller, 'patch', `/admin/venues/${a.venueId}`, {
        description: `Edited by ${caller}`,
      });
      expect({ caller, status: res.status }).toEqual({ caller, status: expected[caller] });
    }
  });

  it('POST /admin/venues: platform admins only', async () => {
    const [city] = (await sql.query<{ id: string }>('SELECT id FROM cities LIMIT 1')).rows;
    for (const caller of CALLERS) {
      const res = await call(caller, 'post', '/admin/venues', {
        cityId: city!.id,
        name: `New theatre by ${caller}`,
        addressLine1: 'Road',
        postalCode: '560001',
        currency: 'INR',
      });
      expect({ caller, status: res.status }).toEqual({
        caller,
        status: caller === 'admin' ? 201 : caller === 'anon' ? 401 : 403,
      });
    }
  });

  it('halls, seat categories and layouts: managers and admins', async () => {
    const expected = expectations(MANAGERS, 201);
    for (const caller of CALLERS) {
      const hall = await call(caller, 'post', `/admin/venues/${a.venueId}/halls`, {
        name: `Hall by ${caller}`,
        formats: ['2D'],
      });
      expect({ caller, what: 'hall', status: hall.status }).toEqual({
        caller,
        what: 'hall',
        status: expected[caller],
      });
      const category = await call(caller, 'post', `/admin/venues/${a.venueId}/seat-categories`, {
        code: `CAT_${caller.toUpperCase()}`,
        name: `Category ${caller}`,
        colorHex: '#123456',
      });
      expect({ caller, what: 'category', status: category.status }).toEqual({
        caller,
        what: 'category',
        status: expected[caller],
      });
      const layout = await call(caller, 'post', `/admin/halls/${a.hallId}/layouts`, {
        spec: simpleSpec(),
      });
      expect({ caller, what: 'layout', status: layout.status }).toEqual({
        caller,
        what: 'layout',
        status: expected[caller],
      });
    }
  });

  it('PATCH halls and categories, publish and preview layouts: managers and admins', async () => {
    const [category] = (
      await sql.query<{ id: string }>(
        `SELECT id FROM seat_categories WHERE venue_id = $1 AND code = 'REGULAR'`,
        [a.venueId],
      )
    ).rows;
    const draft = async () =>
      (await call('admin', 'post', `/admin/halls/${a.hallId}/layouts`, { spec: simpleSpec() }))
        .body as { id: string };
    const expected = expectations(MANAGERS);
    for (const caller of CALLERS) {
      const hall = await call(caller, 'patch', `/admin/halls/${a.hallId}`, {
        formats: ['2D', '3D'],
      });
      expect({ caller, what: 'hall', status: hall.status }).toEqual({
        caller,
        what: 'hall',
        status: expected[caller],
      });
      const cat = await call(caller, 'patch', `/admin/seat-categories/${category!.id}`, {
        sortOrder: 3,
      });
      expect({ caller, what: 'category', status: cat.status }).toEqual({
        caller,
        what: 'category',
        status: expected[caller],
      });
      const { id } = await draft();
      const preview = await call(caller, 'get', `/admin/layouts/${id}`);
      expect({ caller, what: 'preview', status: preview.status }).toEqual({
        caller,
        what: 'preview',
        status: expected[caller],
      });
      const publish = await call(caller, 'post', `/admin/layouts/${id}/publish`);
      expect({ caller, what: 'publish', status: publish.status }).toEqual({
        caller,
        what: 'publish',
        status: expected[caller],
      });
    }
  });
});

describe('scoping', () => {
  it('lists only the theatres a staff member works at', async () => {
    const staff = adminVenuePageSchema.parse(
      (await call('boxOffice', 'get', '/admin/venues')).body,
    );
    expect(staff.items.map((v) => v.id)).toEqual([a.venueId]);
    const other = adminVenuePageSchema.parse(
      (await call('otherStaff', 'get', '/admin/venues')).body,
    );
    expect(other.items.map((v) => v.id)).toEqual([b.venueId]);
    const all = adminVenuePageSchema.parse((await call('admin', 'get', '/admin/venues')).body);
    expect(all.items.map((v) => v.id)).toEqual(expect.arrayContaining([a.venueId, b.venueId]));
  });

  it('pages, searches and filters the admin list', async () => {
    const first = adminVenuePageSchema.parse(
      (await call('admin', 'get', '/admin/venues?limit=1')).body,
    );
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const second = adminVenuePageSchema.parse(
      (await call('admin', 'get', `/admin/venues?limit=1&cursor=${first.nextCursor}`)).body,
    );
    expect(second.items[0]!.name >= first.items[0]!.name).toBe(true);
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);

    const nameA = adminVenueDetailSchema.parse(
      (await call('admin', 'get', `/admin/venues/${a.venueId}`)).body,
    ).name;
    const found = adminVenuePageSchema.parse(
      (await call('admin', 'get', `/admin/venues?q=${encodeURIComponent(nameA.slice(-6))}`)).body,
    );
    expect(found.items.map((v) => v.id)).toEqual([a.venueId]);
    const drafts = adminVenuePageSchema.parse(
      (await call('admin', 'get', '/admin/venues?status=DRAFT')).body,
    );
    expect(drafts.items.every((v) => v.status === 'DRAFT')).toBe(true);
    expect((await call('admin', 'get', '/admin/venues?cursor=bogus')).status).toBe(400);
  });

  it('tells staff what they may do at a theatre', async () => {
    const asBoxOffice = adminVenueDetailSchema.parse(
      (await call('boxOffice', 'get', `/admin/venues/${a.venueId}`)).body,
    );
    expect(asBoxOffice.access).toEqual({ canManage: false, roles: ['BOX_OFFICE'] });
    const asManager = adminVenueDetailSchema.parse(
      (await call('manager', 'get', `/admin/venues/${a.venueId}`)).body,
    );
    expect(asManager.access).toEqual({ canManage: true, roles: ['VENUE_MANAGER'] });
    expect(asManager.halls[0]!.activeLayout).not.toBeNull();
    expect(asManager.seatCategories.map((c) => c.code)).toContain('REGULAR');
  });
});

describe('overview numbers (seeded fixture)', () => {
  it('totals every theatre for a platform admin', async () => {
    const overview = adminOverviewSchema.parse(
      (await call('admin', 'get', '/admin/overview')).body,
    );
    expect(overview.scope.allTheatres).toBe(true);
    const ours = overview.shows.filter((s) => [a.showId, b.showId].includes(s.id));
    expect(ours).toHaveLength(2);
    const showA = ours.find((s) => s.id === a.showId)!;
    // 64 seats − 2 blocked = 62; 5 + 2 + 1 booked; 3 held.
    expect(showA).toMatchObject({ capacity: 62, booked: 8, held: 3 });
    expect(showA.occupancy).toBeCloseTo(8 / 62);
    expect(overview.today).toMatchObject({ shows: 2, seatsSold: 12, capacity: 126 });
    const [inr] = overview.sales;
    expect(inr!.currency).toBe('INR');
    expect(inr!.today).toEqual({ grossMinor: 150_000, bookings: 2, tickets: 9 });
    expect(inr!.last7Days).toEqual({ grossMinor: 180_000, bookings: 3, tickets: 11 });
    expect(inr!.days).toHaveLength(7);
    expect(inr!.days[4]).toMatchObject({ grossMinor: 30_000, bookings: 1, tickets: 2 });
  });

  it('scopes a manager to their theatre', async () => {
    const overview = adminOverviewSchema.parse(
      (await call('manager', 'get', '/admin/overview')).body,
    );
    expect(overview.scope).toEqual({ allTheatres: false, venueCount: 1 });
    expect(overview.shows.map((s) => s.id)).toEqual([a.showId]);
    expect(overview.today).toMatchObject({ shows: 1, seatsSold: 8, capacity: 62 });
    expect(overview.sales[0]!.today).toEqual({ grossMinor: 100_000, bookings: 1, tickets: 5 });
    expect(overview.sales[0]!.last7Days).toEqual({ grossMinor: 130_000, bookings: 2, tickets: 7 });

    const other = adminOverviewSchema.parse(
      (await call('otherStaff', 'get', '/admin/overview')).body,
    );
    expect(other.shows.map((s) => s.id)).toEqual([b.showId]);
    expect(other.sales[0]!.today.grossMinor).toBe(50_000);
  });

  it('shows nothing to staff without theatres', async () => {
    const token = await userWithRole(app, db.url, 'loose-staff@example.com', 'STAFF');
    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const overview = adminOverviewSchema.parse(res.body);
    expect(overview).toMatchObject({ shows: [], sales: [], scope: { venueCount: 0 } });
  });
});

describe('layout versions and validation', () => {
  it('lists versions newest first with the active one marked', async () => {
    const res = await call('manager', 'get', `/admin/halls/${a.hallId}/layouts`);
    const items = (res.body as { items: { version: number; active: boolean; status: string }[] })
      .items;
    expect(items.map((v) => v.version)).toEqual(
      [...items.map((v) => v.version)].sort((x, y) => y - x),
    );
    expect(items.filter((v) => v.active)).toHaveLength(1);
    expect(items.find((v) => v.active)!.status).toBe('PUBLISHED');
  });

  it('returns a stored spec as the starting point', async () => {
    const res = await call('boxOffice', 'get', `/admin/layouts/${a.layoutId}/spec`);
    expect(res.body).toMatchObject({ id: a.layoutId, version: 1 });
    expect((res.body as { spec: { sections: unknown[] } }).spec.sections).toHaveLength(1);
  });

  it('reports geometry and category problems without saving', async () => {
    const before = await sql.query<{ n: number }>('SELECT count(*)::int AS n FROM hall_layouts');
    const bad = simpleSpec(['REGULAR', 'NOPE']);
    bad.hall.widthM = 9;
    bad.screen.widthM = 8;
    const res = await call('manager', 'post', `/admin/halls/${a.hallId}/layouts/validate`, {
      spec: bad,
    });
    expect(res.status).toBe(200);
    const report = layoutValidationReportSchema.parse(res.body);
    expect(report.valid).toBe(false);
    expect(report.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['OUT_OF_BOUNDS', 'UNKNOWN_CATEGORY']),
    );
    const after = await sql.query<{ n: number }>('SELECT count(*)::int AS n FROM hall_layouts');
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);

    const malformed = await call('manager', 'post', `/admin/halls/${a.hallId}/layouts/validate`, {
      spec: { ...simpleSpec(), sections: [] },
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body).toMatchObject({
      fields: [expect.objectContaining({ path: 'spec.sections' })],
    });
  });
});

describe('audit completeness', () => {
  it('records every venue write made above, by its actor', async () => {
    const { rows } = await sql.query<{ action: string; email: string }>(
      `SELECT a.action, u.email FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
       WHERE u.email IN ('manager-a@example.com', 'admin-8a@example.com')`,
    );
    const by = (email: string) =>
      new Set(rows.filter((r) => r.email === email).map((r) => r.action));
    const expected = [
      'venue.update',
      'hall.create',
      'hall.update',
      'seat_category.create',
      'seat_category.update',
      'layout.create',
      'layout.publish',
    ];
    expect([...by('manager-a@example.com')].sort()).toEqual([...expected].sort());
    expect([...by('admin-8a@example.com')].sort()).toEqual([...expected, 'venue.create'].sort());
  });

  it('records nothing for refused writes or reads', async () => {
    const { rows } = await sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
       WHERE u.email IN ('customer-8a@example.com', 'boxoffice-a@example.com', 'manager-b@example.com')`,
    );
    expect(rows[0]!.n).toBe(0);
  });
});
