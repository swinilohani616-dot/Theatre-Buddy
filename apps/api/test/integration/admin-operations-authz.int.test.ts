import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookAndPay, opsApi, staffAt } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { localDate, userWithRole } from '../helpers/catalog-fixtures.js';
import { createCustomers, createOnSaleShow, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

/**
 * Authorization matrix for every endpoint Phase 8B adds or relies on (docs/04 §11): anonymous
 * 401, customers 403, staff of another theatre 403, staff of the theatre allowed for reads
 * (any role) and for writes only as VENUE_MANAGER, platform admins always allowed.
 */

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let mine: OnSaleShow; // the theatre "staff" works at
let other: OnSaleShow; // another theatre
const tokens: Record<'customer' | 'otherStaff' | 'boxOffice' | 'manager' | 'admin', string> = {
  customer: '',
  otherStaff: '',
  boxOffice: '',
  manager: '',
  admin: '',
};
let bookingId: string;
let categoryId: string;

type Caller = keyof typeof tokens | 'anonymous';
type Call = (api: ReturnType<typeof opsApi>) => request.Test;

const api = (caller: Caller) => opsApi(app, caller === 'anonymous' ? null : tokens[caller]);

async function expectStatus(caller: Caller, call: Call, expected: number | number[]) {
  const res = await call(api(caller));
  const allowed = Array.isArray(expected) ? expected : [expected];
  expect(allowed, `${caller}: ${res.status} ${JSON.stringify(res.body)}`).toContain(res.status);
  return res;
}

/** Refused for everyone outside the theatre, whatever the endpoint. */
async function refusedOutside(call: Call) {
  await expectStatus('anonymous', call, 401);
  await expectStatus('customer', call, 403);
  await expectStatus('otherStaff', call, 403);
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  mine = await createOnSaleShow(app, db.url);
  // The fixture names every film "Film": free its slug for the second theatre's film.
  await sql.query(`UPDATE events SET slug = slug || '-first' WHERE id = $1`, [mine.movieId]);
  other = await createOnSaleShow(app, db.url);
  const [customer] = await createCustomers(app, db.url, 1);
  tokens.customer = customer!.token;
  tokens.admin = await userWithRole(
    app,
    db.url,
    `admin-${randomUUID()}@example.com`,
    'PLATFORM_ADMIN',
  );
  tokens.manager = await staffAt(app, db.url, mine.admin, mine.venueId, 'VENUE_MANAGER');
  tokens.boxOffice = await staffAt(app, db.url, mine.admin, mine.venueId, 'BOX_OFFICE');
  tokens.otherStaff = await staffAt(app, db.url, other.admin, other.venueId, 'VENUE_MANAGER');
  bookingId = await bookAndPay(app, mine, customer!.token, ['C1']);
  const { rows } = await sql.query<{ id: string }>(
    `SELECT id FROM seat_categories WHERE venue_id = $1`,
    [mine.venueId],
  );
  categoryId = rows[0]!.id;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('reads: staff of the theatre (any role) and admins', () => {
  const reads: Record<string, Call> = {
    'GET /admin/shows/{id}': (a) => a.get(`/shows/${mine.showId}`),
    'GET /admin/shows/{id}/seat-map': (a) => a.get(`/shows/${mine.showId}/seat-map`),
    'GET /admin/shows/{id}/occupancy': (a) => a.get(`/shows/${mine.showId}/occupancy`),
    'GET /admin/bookings/{id}': (a) => a.get(`/bookings/${bookingId}`),
  };
  it.each(Object.entries(reads))('%s', async (_name, call) => {
    await refusedOutside(call);
    await expectStatus('boxOffice', call, 200);
    await expectStatus('manager', call, 200);
    await expectStatus('admin', call, 200);
  });

  it('lists are scoped to the caller’s theatres', async () => {
    for (const path of ['/operations/options', '/shows', '/bookings']) {
      const call: Call = (a) => a.get(path);
      await expectStatus('anonymous', call, 401);
      await expectStatus('customer', call, 403);
      const venueIdsOf = (body: unknown): string[] => {
        if (path === '/operations/options') {
          return (body as { venues: { id: string }[] }).venues.map((v) => v.id);
        }
        const items = (
          body as { items: Array<{ venue?: { id: string }; show?: { venueId: string } }> }
        ).items;
        return items.map((i) => i.venue?.id ?? i.show!.venueId);
      };
      const outsider = venueIdsOf((await expectStatus('otherStaff', call, 200)).body);
      expect(outsider).not.toContain(mine.venueId);
      const staff = venueIdsOf((await expectStatus('boxOffice', call, 200)).body);
      expect(staff.every((id) => id === mine.venueId)).toBe(true);
      expect(staff).toContain(mine.venueId);
      const admin = venueIdsOf((await expectStatus('admin', call, 200)).body);
      expect(admin).toEqual(expect.arrayContaining([mine.venueId]));
    }
  });

  it('staff cannot widen the scope with a filter', async () => {
    const res = await expectStatus(
      'otherStaff',
      (a) => a.get(`/bookings?venueId=${mine.venueId}`),
      200,
    );
    expect(res.body.items).toEqual([]);
  });
});

describe('writes: managers of the theatre and admins', () => {
  const day = (offset: number) => localDate('Asia/Kolkata', offset);
  const schedule = (offset: number) => ({
    eventId: mine.movieId,
    hallId: mine.hallId,
    format: '2D',
    startDate: day(offset),
    endDate: day(offset),
    times: ['09:00'],
  });
  const writes: Record<string, { call: Call; ok: number[] }> = {
    'POST /admin/shows/schedule/preview': {
      call: (a) => a.post('/shows/schedule/preview', schedule(5)),
      ok: [200],
    },
    'POST /admin/shows/schedule': {
      call: (a) => a.post('/shows/schedule', schedule(6)),
      ok: [201],
    },
    'PUT /admin/shows/prices': {
      call: (a) =>
        a.put('/shows/prices', {
          showIds: [mine.showId],
          prices: [{ categoryId, amountMinor: 20000 }],
        }),
      ok: [200],
    },
    'PUT /admin/shows/{id}/prices': {
      call: (a) =>
        a.put(`/shows/${mine.showId}/prices`, { prices: [{ categoryId, amountMinor: 20000 }] }),
      ok: [200],
    },
    'POST /admin/shows/{id}/seats/block': {
      call: (a) =>
        a.post(`/shows/${mine.showId}/seats/block`, {
          seatIds: [mine.seat('D16')],
          reason: 'BROKEN',
        }),
      ok: [200],
    },
    'POST /admin/shows/{id}/seats/unblock': {
      call: (a) => a.post(`/shows/${mine.showId}/seats/unblock`, { seatIds: [mine.seat('D16')] }),
      ok: [200],
    },
  };
  it.each(Object.entries(writes))('%s', async (_name, { call, ok }) => {
    await refusedOutside(call);
    await expectStatus('boxOffice', call, 403);
    await expectStatus('manager', call, ok);
    await expectStatus('admin', call, ok);
  });

  it('POST /admin/shows/{id}/close-sales and open-sales', async () => {
    const close: Call = (a) => a.post(`/shows/${mine.showId}/close-sales`);
    const open: Call = (a) => a.post(`/shows/${mine.showId}/open-sales`);
    for (const call of [close, open]) {
      await refusedOutside(call);
      await expectStatus('boxOffice', call, 403);
    }
    await expectStatus('manager', close, 200);
    await expectStatus('admin', open, 200);
    await expectStatus('admin', close, 200);
    await expectStatus('manager', open, 200);
  });

  it('POST /admin/bookings/{id}/refund', async () => {
    const refund: Call = (a) =>
      a
        .post(`/bookings/${bookingId}/refund`, { reason: 'Customer called the box office' })
        .set('Idempotency-Key', randomUUID());
    await refusedOutside(refund);
    await expectStatus('boxOffice', refund, 403);
    await expectStatus('manager', refund, [200, 202]);
    // Already refunded: the admin is allowed in, but the booking cannot be refunded twice.
    await expectStatus('admin', refund, 409);
  });

  it('POST /admin/shows/{id}/cancel (last: it ends the show)', async () => {
    const cancel: Call = (a) =>
      a.post(`/shows/${mine.showId}/cancel`, { reason: 'Projector fault' });
    await refusedOutside(cancel);
    await expectStatus('boxOffice', cancel, 403);
    await expectStatus('manager', cancel, 200);
    await expectStatus('admin', cancel, 200); // repeating it is harmless
  });
});
