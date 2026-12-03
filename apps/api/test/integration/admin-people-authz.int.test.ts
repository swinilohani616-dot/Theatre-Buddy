import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, registerUser } from '../helpers/app.js';
import { userWithRole } from '../helpers/catalog-fixtures.js';
import { createOnSaleShow, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

/**
 * Authorization matrix for every Phase 8C endpoint (docs/09 Phase 8): anonymous callers get
 * 401, customers and theatre staff 403, platform admins the documented success status.
 */

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
const tokens: Record<'customer' | 'staff' | 'admin', string> = {
  customer: '',
  staff: '',
  admin: '',
};
const ids: Record<string, string> = {};

type Method = 'get' | 'post' | 'patch' | 'delete';
interface Endpoint {
  method: Method;
  path: () => string;
  body?: () => object;
  /** Status a platform admin gets. */
  adminStatus: number;
}

/** In run order: writes that need an id created by an earlier row come after it. */
const ENDPOINTS: Endpoint[] = [
  { method: 'get', path: () => '/admin/users?q=target', adminStatus: 200 },
  { method: 'get', path: () => `/admin/users/${ids.target}`, adminStatus: 200 },
  { method: 'get', path: () => `/admin/users/${ids.target}/bookings`, adminStatus: 200 },
  {
    method: 'patch',
    path: () => `/admin/users/${ids.target}`,
    body: () => ({ status: 'ACTIVE' }),
    adminStatus: 200,
  },
  {
    method: 'post',
    path: () => `/admin/users/${ids.target}/staff-roles`,
    body: () => ({ venueId: show.venueId, role: 'BOX_OFFICE' }),
    adminStatus: 201,
  },
  {
    method: 'delete',
    path: () => `/admin/users/${ids.target}/staff-roles/${ids.assignment}`,
    adminStatus: 204,
  },
  { method: 'get', path: () => '/admin/audit-logs?action=user.', adminStatus: 200 },
  { method: 'get', path: () => '/admin/audit-logs/facets', adminStatus: 200 },
  { method: 'get', path: () => `/admin/audit-logs/${ids.auditId}`, adminStatus: 200 },
  { method: 'get', path: () => '/admin/coupons', adminStatus: 200 },
  {
    method: 'post',
    path: () => '/admin/coupons',
    body: () => ({
      code: 'AUTHZ10',
      description: null,
      discount: { type: 'FLAT', amountMinor: 1000 },
      minOrderMinor: null,
      validFrom: null,
      validUntil: null,
      usageLimitTotal: null,
      usageLimitPerUser: null,
      venueId: null,
      eventId: null,
    }),
    adminStatus: 201,
  },
  { method: 'get', path: () => `/admin/coupons/${ids.coupon}`, adminStatus: 200 },
  {
    method: 'patch',
    path: () => `/admin/coupons/${ids.coupon}`,
    body: () => ({ status: 'INACTIVE' }),
    adminStatus: 200,
  },
  { method: 'get', path: () => '/admin/lookups', adminStatus: 200 },
];

function call(endpoint: Endpoint, token?: string) {
  const agent = request(app.getHttpServer());
  let req = agent[endpoint.method](`/api/v1${endpoint.path()}`);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  return endpoint.body ? req.send(endpoint.body()) : req;
}

/** Test names are built before `beforeAll` runs, so ids may still be undefined here. */
const label = (e: Endpoint) =>
  `${e.method.toUpperCase()} ${e.path().replace(/[0-9a-f-]{36}|undefined/g, ':id')}`;

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  tokens.admin = await userWithRole(app, db.url, 'admin-matrix@example.com', 'PLATFORM_ADMIN');
  tokens.staff = await userWithRole(app, db.url, 'staff-matrix@example.com', 'STAFF');
  tokens.customer = await userWithRole(app, db.url, 'customer-matrix@example.com', 'CUSTOMER');
  // The staff account manages the test theatre, so a 403 here is about the platform role.
  const { rows: staff } = await sql.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'staff-matrix@example.com'`,
  );
  await sql.query(
    `INSERT INTO venue_staff_roles (user_id, venue_id, role) VALUES ($1, $2, 'VENUE_MANAGER')`,
    [staff[0]!.id, show.venueId],
  );
  ids.target = (await registerUser(app, 'target-matrix@example.com')).auth.user.id;
  // Existing rows for the write endpoints to act on, so a refusal is about the role, not a 404.
  const { rows: assignment } = await sql.query<{ id: string }>(
    `INSERT INTO venue_staff_roles (user_id, venue_id, role) VALUES ($1, $2, 'SCANNER')
     RETURNING id`,
    [ids.target, show.venueId],
  );
  ids.assignment = assignment[0]!.id;
  const { rows: coupon } = await sql.query<{ id: string }>(
    `INSERT INTO coupons (code, discount_type, discount_value) VALUES ('SEEDED', 'FLAT', 500)
     RETURNING id`,
  );
  ids.coupon = coupon[0]!.id;
  const { rows: audit } = await sql.query<{ id: string }>(
    `SELECT id::text FROM audit_logs ORDER BY id DESC LIMIT 1`,
  );
  ids.auditId = audit[0]!.id;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('Phase 8C authorization matrix', () => {
  it.each(ENDPOINTS.map((e) => [label(e), e] as const))(
    '%s: anonymous 401, customer 403, staff 403',
    async (_name, endpoint) => {
      expect((await call(endpoint)).status).toBe(401);
      const customer = await call(endpoint, tokens.customer);
      expect(customer.status).toBe(403);
      expect(customer.body).toMatchObject({ code: 'FORBIDDEN' });
      expect((await call(endpoint, tokens.staff)).status).toBe(403);
    },
  );

  it('admits platform admins to every endpoint', async () => {
    for (const endpoint of ENDPOINTS) {
      const res = await call(endpoint, tokens.admin);
      expect({ endpoint: label(endpoint), status: res.status }).toEqual({
        endpoint: label(endpoint),
        status: endpoint.adminStatus,
      });
    }
  });

  it('left no trace of the refused calls in the data', async () => {
    // Every write above by a refused caller must have changed nothing: the only audit rows
    // from Phase 8C actions were written by the admin.
    const { rows } = await sql.query<{ email: string }>(
      `SELECT DISTINCT u.email::text AS email FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
       WHERE a.action LIKE 'user.%' OR a.action LIKE 'coupon.%'`,
    );
    expect(rows.map((r) => r.email)).toEqual(['admin-matrix@example.com']);
  });
});
