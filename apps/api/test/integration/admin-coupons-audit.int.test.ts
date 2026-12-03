import type { INestApplication } from '@nestjs/common';
import {
  adminCouponPageSchema,
  adminCouponSchema,
  auditDetailSchema,
  auditFacetsSchema,
  auditPageSchema,
  quoteResponseSchema,
  type CreateCouponInput,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, registerUser } from '../helpers/app.js';
import { userWithRole } from '../helpers/catalog-fixtures.js';
import { checkoutApi } from '../helpers/checkout.js';
import { createOnSaleShow, holdsApi, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let adminToken: string;
let adminId: string;
let customerToken: string;

const http = () => request(app.getHttpServer());
const admin = {
  get: (path: string) => http().get(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`),
  post: (path: string, body: object) =>
    http().post(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`).send(body),
  patch: (path: string, body: object) =>
    http().patch(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`).send(body),
};

const coupon = (over: Partial<CreateCouponInput> = {}): CreateCouponInput => ({
  code: 'ADMIN20',
  description: '20% off, up to ₹50',
  discount: { type: 'PERCENT', percentBps: 2000, maxDiscountMinor: 5000 },
  minOrderMinor: 10_000,
  validFrom: null,
  validUntil: null,
  usageLimitTotal: 100,
  usageLimitPerUser: 1,
  venueId: null,
  eventId: null,
  ...over,
});

async function couponAudit(id: string) {
  const { rows } = await sql.query<{ action: string; before: unknown; after: unknown }>(
    `SELECT action, before, after FROM audit_logs
     WHERE entity_type = 'coupon' AND entity_id = $1 ORDER BY id`,
    [id],
  );
  return rows;
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  adminToken = await userWithRole(app, db.url, 'coupon-admin@example.com', 'PLATFORM_ADMIN');
  const { rows } = await sql.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'coupon-admin@example.com'`,
  );
  adminId = rows[0]!.id;
  customerToken = (await registerUser(app, 'shopper@example.com')).auth.accessToken;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('coupons', () => {
  let couponId: string;

  it('creates a coupon that applies at checkout quote, and counts its use', async () => {
    const created = adminCouponSchema.parse(
      (
        await admin
          .post('/admin/coupons', coupon({ code: 'admin20', venueId: show.venueId }))
          .expect(201)
      ).body,
    );
    couponId = created.id;
    expect(created).toMatchObject({
      code: 'ADMIN20',
      status: 'ACTIVE',
      venue: { id: show.venueId },
      usage: { reserved: 0, redeemed: 0, released: 0 },
    });

    // Two seats at ₹200: 20 % is ₹80, capped at ₹50.
    const hold = await holdsApi(app, customerToken)
      .create(show.showId, [show.seat('B5'), show.seat('B6')])
      .expect(201);
    const checkout = checkoutApi(app, customerToken);
    const quote = quoteResponseSchema.parse(
      (await checkout.quote(hold.body.holdId, 'admin20').expect(200)).body,
    );
    expect(quote.coupon).toEqual({ code: 'ADMIN20', applied: true });
    expect(quote.subtotal.amountMinor).toBe(40_000);
    expect(quote.discount.amountMinor).toBe(5_000);

    await checkout
      .create({
        holdId: hold.body.holdId,
        quotedTotalMinor: quote.total.amountMinor,
        couponCode: 'ADMIN20',
      })
      .expect(201);
    const after = adminCouponSchema.parse(
      (await admin.get(`/admin/coupons/${couponId}`).expect(200)).body,
    );
    expect(after.usage).toEqual({ reserved: 1, redeemed: 0, released: 0 });
  });

  it('lists, searches and pages coupons', async () => {
    await admin
      .post(
        '/admin/coupons',
        coupon({ code: 'FLAT75', discount: { type: 'FLAT', amountMinor: 7500 } }),
      )
      .expect(201);
    const all = adminCouponPageSchema.parse((await admin.get('/admin/coupons').expect(200)).body);
    expect(all.items.map((c) => c.code)).toEqual(['FLAT75', 'ADMIN20']);
    const search = adminCouponPageSchema.parse(
      (await admin.get('/admin/coupons?q=flat').expect(200)).body,
    );
    expect(search.items.map((c) => c.code)).toEqual(['FLAT75']);
    const page = adminCouponPageSchema.parse(
      (await admin.get('/admin/coupons?limit=1').expect(200)).body,
    );
    const next = adminCouponPageSchema.parse(
      (await admin.get(`/admin/coupons?limit=1&cursor=${page.nextCursor}`).expect(200)).body,
    );
    expect(next.items.map((c) => c.code)).toEqual(['ADMIN20']);
  });

  it('rejects invalid coupons with field errors', async () => {
    const duplicate = await admin.post('/admin/coupons', coupon({ code: 'Admin20' })).expect(409);
    expect(duplicate.body).toMatchObject({ code: 'NAME_TAKEN' });

    const percent = await admin
      .post(
        '/admin/coupons',
        coupon({
          code: 'BAD1',
          discount: { type: 'PERCENT', percentBps: 0, maxDiscountMinor: null },
        }),
      )
      .expect(400);
    expect(percent.body.fields[0].path).toBe('discount.percentBps');

    await admin
      .post(
        '/admin/coupons',
        coupon({
          code: 'BAD2',
          validFrom: '2026-12-10T00:00:00Z',
          validUntil: '2026-12-09T00:00:00Z',
        }),
      )
      .expect(400);
    const scope = await admin
      .post(
        '/admin/coupons',
        coupon({ code: 'BAD3', eventId: '0190f0a0-0000-7000-8000-000000000000' }),
      )
      .expect(400);
    expect(scope.body.fields).toEqual([{ path: 'eventId', message: 'This movie does not exist' }]);

    // The merged window is checked on update.
    await admin
      .patch(`/admin/coupons/${couponId}`, { validFrom: '2030-01-01T00:00:00Z' })
      .expect(200);
    await admin
      .patch(`/admin/coupons/${couponId}`, { validUntil: '2029-01-01T00:00:00Z' })
      .expect(400);
    await admin.patch(`/admin/coupons/${couponId}`, { validFrom: null }).expect(200);

    const { rows } = await sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM coupons WHERE code IN ('BAD1', 'BAD2', 'BAD3')`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('edits and deactivates, which checkout respects', async () => {
    const edited = adminCouponSchema.parse(
      (
        await admin
          .patch(`/admin/coupons/${couponId}`, {
            discount: { type: 'FLAT', amountMinor: 3000 },
            eventId: show.movieId,
          })
          .expect(200)
      ).body,
    );
    expect(edited.discount).toEqual({ type: 'FLAT', amountMinor: 3000 });
    expect(edited.event).toEqual({ id: show.movieId, title: 'Film' });

    await admin.patch(`/admin/coupons/${couponId}`, { status: 'INACTIVE' }).expect(200);
    const other = (await registerUser(app, 'shopper2@example.com')).auth.accessToken;
    const hold = await holdsApi(app, other)
      .create(show.showId, [show.seat('C5')])
      .expect(201);
    const quote = quoteResponseSchema.parse(
      (await checkoutApi(app, other).quote(hold.body.holdId, 'ADMIN20').expect(200)).body,
    );
    expect(quote.coupon).toEqual({ code: 'ADMIN20', applied: false, reason: 'INACTIVE' });
    await holdsApi(app, other).release(hold.body.holdId).expect(204);

    const audit = await couponAudit(couponId);
    expect(audit.map((a) => a.action)).toEqual([
      'coupon.create',
      'coupon.update',
      'coupon.update',
      'coupon.update',
      'coupon.deactivate',
    ]);
    expect(audit[0]!.before).toBeNull();
    expect(audit[0]!.after).toMatchObject({ code: 'ADMIN20', status: 'ACTIVE' });
    expect(audit[3]!.before).toMatchObject({
      discount: { type: 'PERCENT', percentBps: 2000, maxDiscountMinor: 5000 },
      eventId: null,
    });
    expect(audit[3]!.after).toMatchObject({
      discount: { type: 'FLAT', amountMinor: 3000 },
      eventId: show.movieId,
    });
    expect(audit[4]).toMatchObject({ before: { status: 'ACTIVE' }, after: { status: 'INACTIVE' } });
  });
});

describe('GET /admin/audit-logs', () => {
  const list = async (query: string) =>
    auditPageSchema.parse((await admin.get(`/admin/audit-logs${query}`).expect(200)).body);

  it('filters by actor, action, entity, theatre and date, newest first', async () => {
    const mine = await list(`?actorUserId=${adminId}&limit=100`);
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((i) => i.actor?.id === adminId)).toBe(true);
    const ids = mine.items.map((i) => Number(i.id));
    expect(ids).toEqual([...ids].sort((a, b) => b - a));

    const byEmail = await list('?actor=coupon-admin&limit=100');
    expect(byEmail.items.map((i) => i.id)).toEqual(mine.items.map((i) => i.id));

    const prefix = await list('?action=coupon.');
    expect(new Set(prefix.items.map((i) => i.action))).toEqual(
      new Set(['coupon.create', 'coupon.update', 'coupon.deactivate']),
    );
    const exact = await list('?action=coupon.deactivate');
    expect(exact.items).toHaveLength(1);
    // "%" is not a wildcard.
    expect((await list('?action=coupon%25.')).items).toEqual([]);

    const venue = await list(`?venueId=${show.venueId}&limit=100`);
    const types = new Set(venue.items.map((i) => i.entityType));
    // The theatre itself, its hall, category, layout and show, and the coupon scoped to it.
    for (const type of ['venue', 'hall', 'seat_category', 'layout', 'show', 'coupon']) {
      expect(types).toContain(type);
    }
    expect(venue.items.some((i) => i.entityType === 'city')).toBe(false);

    const entity = await list(`?entityType=show&entityId=${show.showId}`);
    expect(entity.items.map((i) => i.action).sort()).toEqual(
      ['show.create', 'show.open_sales'].sort(),
    );

    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await list(`?from=${encodeURIComponent(future)}`)).items).toEqual([]);
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect((await list(`?to=${encodeURIComponent(past)}`)).items).toEqual([]);
    await admin
      .get(`/admin/audit-logs?from=${encodeURIComponent(future)}&to=${encodeURIComponent(past)}`)
      .expect(400);
  });

  it('pages with a cursor and shows before/after in the detail', async () => {
    const first = await list('?limit=2');
    expect(first.items).toHaveLength(2);
    const second = await list(`?limit=2&cursor=${first.nextCursor}`);
    expect(Number(second.items[0]!.id)).toBeLessThan(Number(first.items[1]!.id));
    await admin.get('/admin/audit-logs?cursor=xyz').expect(400);

    const deactivate = (await list('?action=coupon.deactivate')).items[0]!;
    const detail = auditDetailSchema.parse(
      (await admin.get(`/admin/audit-logs/${deactivate.id}`).expect(200)).body,
    );
    expect(detail).toMatchObject({
      action: 'coupon.deactivate',
      actorType: 'USER',
      actor: { email: 'coupon-admin@example.com' },
      before: { status: 'ACTIVE' },
      after: { status: 'INACTIVE' },
    });
    await admin.get('/admin/audit-logs/999999999').expect(404);
    await admin.get('/admin/audit-logs/abc').expect(404);
  });

  it('lists the actions and entity types for the filters', async () => {
    const facets = auditFacetsSchema.parse(
      (await admin.get('/admin/audit-logs/facets').expect(200)).body,
    );
    expect(facets.actions).toContain('coupon.create');
    expect(facets.entityTypes).toEqual([...facets.entityTypes].sort());
    expect(facets.entityTypes).toContain('coupon');
  });
});

describe('GET /admin/lookups', () => {
  it('lists every theatre and non-archived movie for the pickers', async () => {
    const res = await admin.get('/admin/lookups').expect(200);
    expect(res.body.venues).toEqual([expect.objectContaining({ id: show.venueId })]);
    expect(res.body.events).toEqual([{ id: show.movieId, title: 'Film', status: 'PUBLISHED' }]);
  });
});
