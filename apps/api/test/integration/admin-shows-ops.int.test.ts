import type { INestApplication } from '@nestjs/common';
import {
  adminShowDetailSchema,
  adminShowPageSchema,
  schedulePreviewResponseSchema,
  scheduleShowsResponseSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditActions, opsApi } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { localDate, userWithRole } from '../helpers/catalog-fixtures.js';
import { createOnSaleShow, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let ops: ReturnType<typeof opsApi>;
let categoryId: string;

const day = (offset: number) => localDate('Asia/Kolkata', offset);

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url); // 14:00 IST, 100 minutes, three days from now
  ops = opsApi(app, await userWithRole(app, db.url, 'ops-admin@example.com', 'PLATFORM_ADMIN'));
  const { rows } = await sql.query<{ id: string }>(
    `SELECT id FROM seat_categories WHERE venue_id = $1`,
    [show.venueId],
  );
  categoryId = rows[0]!.id;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('scheduling with recurrence', () => {
  const request = {
    get eventId() {
      return show.movieId;
    },
    get hallId() {
      return show.hallId;
    },
    format: '2D',
    get startDate() {
      return day(3);
    },
    get endDate() {
      return day(4);
    },
    // Day 3 has the existing 14:00 show (100 min, hall busy until 15:55): 13:00 and 15:00
    // clash with it, 18:00 is free, 19:00 overlaps 18:00 of the same request. Day 4 is empty:
    // 13:00, 15:00 (13:00 + 100 + 15 = 14:55) and 18:00 are free, 19:00 overlaps 18:00.
    times: ['13:00', '15:00', '18:00', '19:00'],
  };

  it('previews every occurrence with its clash, in the theatre time zone', async () => {
    const res = await ops.post('/shows/schedule/preview', { ...request }).expect(200);
    const preview = schedulePreviewResponseSchema.parse(res.body);
    expect(preview.timezone).toBe('Asia/Kolkata');
    const summary = preview.occurrences.map((o) => `${o.localDate} ${o.localTime} ${o.skipReason}`);
    expect(summary).toEqual([
      `${day(3)} 13:00 HALL_OVERLAP`,
      `${day(3)} 15:00 HALL_OVERLAP`,
      `${day(3)} 18:00 null`,
      `${day(3)} 19:00 OVERLAPS_REQUEST`,
      `${day(4)} 13:00 null`,
      `${day(4)} 15:00 null`,
      `${day(4)} 18:00 null`,
      `${day(4)} 19:00 OVERLAPS_REQUEST`,
    ]);
    expect(preview.occurrences[0]!.clashesWith?.showId).toBe(show.showId);
    expect(preview.occurrences[2]!.startsAt).toBe(`${day(3)}T12:30:00.000Z`); // 18:00 IST
    expect([preview.createCount, preview.skipCount]).toEqual([4, 4]);
    expect(await sql.query('SELECT 1 FROM shows WHERE hall_id = $1', [show.hallId])).toMatchObject({
      rowCount: 1,
    });
  });

  it('creates the free occurrences with prices, skips the rest, and audits each show', async () => {
    const res = await ops
      .post('/shows/schedule', { ...request, prices: [{ categoryId, amountMinor: 25000 }] })
      .expect(201);
    const result = scheduleShowsResponseSchema.parse(res.body);
    expect(result.created).toHaveLength(4);
    expect(result.skipped.map((s) => s.reason).sort()).toEqual([
      'HALL_OVERLAP',
      'HALL_OVERLAP',
      'OVERLAPS_REQUEST',
      'OVERLAPS_REQUEST',
    ]);
    for (const created of result.created) {
      expect(await auditActions(sql, 'show', created.showId)).toEqual(['show.create']);
      const prices = await sql.query(
        'SELECT price_minor FROM show_category_prices WHERE show_id = $1',
        [created.showId],
      );
      expect(prices.rows).toEqual([{ price_minor: '25000' }]);
    }
    // Repeating the request creates nothing: everything now clashes.
    const again = scheduleShowsResponseSchema.parse(
      (await ops.post('/shows/schedule', { ...request }).expect(201)).body,
    );
    expect(again.created).toEqual([]);
  });

  it('rejects bad input', async () => {
    await ops.post('/shows/schedule/preview', { ...request, endDate: day(2) }).expect(400);
    await ops.post('/shows/schedule/preview', { ...request, times: ['25:00'] }).expect(400);
    await ops.post('/shows/schedule/preview', { ...request, format: 'IMAX' }).expect(400);
  });
});

describe('list, pricing grid and sales', () => {
  it('lists and filters shows with seat counts', async () => {
    const all = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}`).expect(200)).body,
    );
    expect(all.items.length).toBe(5);
    const onDay = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}&date=${day(4)}`).expect(200)).body,
    );
    expect(onDay.items).toHaveLength(3);
    const onSale = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}&status=ON_SALE`).expect(200)).body,
    );
    expect(onSale.items.map((s) => s.id)).toEqual([show.showId]);
    expect(onSale.items[0]!.seats).toEqual({
      total: 64,
      available: 64,
      held: 0,
      booked: 0,
      blocked: 0,
    });
    // Paging with a cursor visits every show once.
    const first = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}&limit=3`).expect(200)).body,
    );
    const second = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}&limit=3&cursor=${first.nextCursor}`).expect(200))
        .body,
    );
    expect([...first.items, ...second.items].map((s) => s.id)).toEqual(all.items.map((s) => s.id));
    expect(second.nextCursor).toBeNull();
  });

  it('bulk-edits prices across shows and audits before and after', async () => {
    const { items } = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}`).expect(200)).body,
    );
    const ids = items.map((s) => s.id);
    await ops
      .put('/shows/prices', { showIds: ids, prices: [{ categoryId, amountMinor: 30000 }] })
      .expect(200, { updated: 5 });
    const { rows } = await sql.query(
      `SELECT DISTINCT price_minor FROM show_category_prices WHERE show_id = ANY($1::uuid[])`,
      [ids],
    );
    expect(rows).toEqual([{ price_minor: '30000' }]);
    for (const id of ids) {
      expect(await auditActions(sql, 'show', id)).toContain('show.prices.update');
    }
    const { rows: audit } = await sql.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_logs WHERE entity_id = $1 AND action = 'show.prices.update'`,
      [show.showId],
    );
    expect(audit[0]).toEqual({
      before: [{ categoryId, amountMinor: 20000 }],
      after: [{ categoryId, amountMinor: 30000 }],
    });
    // A category of another theatre is refused.
    await ops
      .put('/shows/prices', {
        showIds: ids,
        prices: [{ categoryId: '00000000-0000-7000-8000-000000000000', amountMinor: 1 }],
      })
      .expect(400);
  });

  it('opens, closes and reopens sales, audited', async () => {
    const detail = adminShowPageSchema.parse(
      (await ops.get(`/shows?hallId=${show.hallId}&status=SCHEDULED`).expect(200)).body,
    ).items[0]!;
    await ops.post(`/shows/${detail.id}/open-sales`).expect(200);
    await ops
      .post(`/shows/${detail.id}/close-sales`)
      .expect(200, { id: detail.id, status: 'SALES_CLOSED' });
    await ops.post(`/shows/${detail.id}/close-sales`).expect(409);
    await ops.post(`/shows/${detail.id}/open-sales`).expect(200);
    expect(await auditActions(sql, 'show', detail.id)).toEqual([
      'show.create',
      'show.prices.update',
      'show.open_sales',
      'show.close_sales',
      'show.open_sales',
    ]);
    const fresh = adminShowDetailSchema.parse(
      (await ops.get(`/shows/${detail.id}`).expect(200)).body,
    );
    expect(fresh.status).toBe('ON_SALE');
    expect(fresh.categories.map((c) => c.id)).toEqual([categoryId]);
    expect(fresh.seats?.total).toBe(64);
  });

  it('serves options for the forms', async () => {
    const res = await ops.get('/operations/options').expect(200);
    const venue = (
      res.body as { venues: { id: string; canManage: boolean; halls: unknown[] }[] }
    ).venues.find((v) => v.id === show.venueId);
    expect(venue).toMatchObject({
      canManage: true,
      halls: [expect.objectContaining({ id: show.hallId, hasLayout: true })],
    });
  });
});
