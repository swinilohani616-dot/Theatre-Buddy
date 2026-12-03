import type { INestApplication } from '@nestjs/common';
import {
  adminUserDetailSchema,
  adminUserPageSchema,
  authResponseSchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, CSRF, PASSWORD, refreshCookie, registerUser } from '../helpers/app.js';
import { userWithRole } from '../helpers/catalog-fixtures.js';
import { createOnSaleShow, type OnSaleShow } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let adminToken: string;
let adminId: string;

const http = () => request(app.getHttpServer());
const as = (token: string) => ({
  get: (path: string) => http().get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`),
  patch: (path: string, body: object) =>
    http().patch(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
  post: (path: string, body: object) =>
    http().post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
  delete: (path: string) => http().delete(`/api/v1${path}`).set('Authorization', `Bearer ${token}`),
});

const login = (email: string) =>
  http().post('/api/v1/auth/login').send({ email, password: PASSWORD });

async function idOf(email: string): Promise<string> {
  const { rows } = await sql.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    email,
  ]);
  return rows[0]!.id;
}

/** Audit rows about one user, oldest first. */
async function auditFor(userId: string) {
  const { rows } = await sql.query<{
    action: string;
    actor_user_id: string;
    before: unknown;
    after: unknown;
  }>(
    `SELECT action, actor_user_id, before, after FROM audit_logs
     WHERE entity_type = 'user' AND entity_id = $1 ORDER BY id`,
    [userId],
  );
  return rows;
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  adminToken = await userWithRole(app, db.url, 'root@example.com', 'PLATFORM_ADMIN');
  adminId = await idOf('root@example.com');
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('GET /admin/users', () => {
  it('searches by name or email, filters by role and status, and pages', async () => {
    await registerUser(app, 'meera.search@example.com', { fullName: 'Meera Iyer' });
    await registerUser(app, 'zed.search@example.com', { fullName: 'Zed Search' });
    await registerUser(app, 'other@example.com', { fullName: 'Meera Nair' });

    const byName = adminUserPageSchema.parse(
      (await as(adminToken).get('/admin/users?q=meera').expect(200)).body,
    );
    expect(byName.items.map((u) => u.email).sort()).toEqual([
      'meera.search@example.com',
      'other@example.com',
    ]);

    const byEmail = adminUserPageSchema.parse(
      (await as(adminToken).get('/admin/users?q=SEARCH@example').expect(200)).body,
    );
    expect(byEmail.items).toHaveLength(2);

    // LIKE wildcards are literal.
    const wildcard = await as(adminToken).get('/admin/users?q=%25').expect(200);
    expect(wildcard.body.items).toEqual([]);

    const admins = adminUserPageSchema.parse(
      (await as(adminToken).get('/admin/users?role=PLATFORM_ADMIN').expect(200)).body,
    );
    expect(admins.items.every((u) => u.role === 'PLATFORM_ADMIN')).toBe(true);

    const first = adminUserPageSchema.parse(
      (await as(adminToken).get('/admin/users?q=search&limit=1').expect(200)).body,
    );
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const second = adminUserPageSchema.parse(
      (
        await as(adminToken)
          .get(`/admin/users?q=search&limit=1&cursor=${first.nextCursor}`)
          .expect(200)
      ).body,
    );
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    expect(second.nextCursor).toBeNull();

    await as(adminToken).get('/admin/users?cursor=bm90LWEtdXVpZA').expect(400);
    await as(adminToken).get('/admin/users?role=GOD').expect(400);
  });

  it('returns a user with staff roles, bookings and sign-ins', async () => {
    const session = await registerUser(app, 'detail@example.com');
    const id = session.auth.user.id;
    await login('detail@example.com').expect(200);
    const detail = adminUserDetailSchema.parse(
      (await as(adminToken).get(`/admin/users/${id}`).expect(200)).body,
    );
    expect(detail).toMatchObject({
      email: 'detail@example.com',
      role: 'CUSTOMER',
      status: 'ACTIVE',
      staffRoles: [],
      bookings: { total: 0, confirmed: 0, recent: [] },
      activeSessionCount: 2,
    });
    expect(detail.signIns).toHaveLength(2);
    expect(detail.lastLoginAt).not.toBeNull();

    await as(adminToken).get(`/admin/users/${id}/bookings`).expect(200, {
      items: [],
      nextCursor: null,
    });
    await as(adminToken).get('/admin/users/0190f0a0-0000-7000-8000-000000000000').expect(404);
    await as(adminToken).get('/admin/users/not-a-uuid').expect(404);
  });
});

describe('suspension', () => {
  it('ends every session at once and blocks sign-in until reactivated', async () => {
    const session = await registerUser(app, 'suspend-me@example.com');
    const id = session.auth.user.id;
    const before = session.auth.accessToken;
    await as(before).get('/me').expect(200);

    const res = await as(adminToken)
      .patch(`/admin/users/${id}`, { status: 'SUSPENDED' })
      .expect(200);
    expect(adminUserDetailSchema.parse(res.body)).toMatchObject({
      status: 'SUSPENDED',
      activeSessionCount: 0,
    });

    // The access token issued before the suspension is refused on its next use.
    const refused = await as(before).get('/me').expect(403);
    expect(refused.body).toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
    // The refresh token was revoked.
    const refreshed = await http()
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', session.cookie)
      .expect(401);
    expect(refreshed.body).toMatchObject({ code: 'SESSION_REVOKED' });
    // Signing in again fails with a clear error.
    const signIn = await login('suspend-me@example.com').expect(403);
    expect(signIn.body).toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
      title: 'This account has been suspended',
    });
    // Public pages still work for the old token, as an anonymous visitor.
    await http()
      .get(`/api/v1/shows/${show.showId}`)
      .set('Authorization', `Bearer ${before}`)
      .expect(200);

    await as(adminToken).patch(`/admin/users/${id}`, { status: 'ACTIVE' }).expect(200);
    const back = await login('suspend-me@example.com').expect(200);
    const fresh = authResponseSchema.parse(back.body).accessToken;
    await as(fresh).get('/me').expect(200);
    expect(refreshCookie(back)).toBeDefined();
    // Old sessions stay revoked after reactivation.
    await http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', session.cookie).expect(401);

    const audit = await auditFor(id);
    expect(audit.map((a) => [a.action, a.before, a.after])).toEqual([
      ['user.suspend', { status: 'ACTIVE' }, { status: 'SUSPENDED', sessionsRevoked: true }],
      ['user.reactivate', { status: 'SUSPENDED' }, { status: 'ACTIVE' }],
    ]);
    expect(audit.every((a) => a.actor_user_id === adminId)).toBe(true);
  });
});

describe('role changes', () => {
  it('applies a role change to tokens already issued', async () => {
    const token = await userWithRole(app, db.url, 'promote@example.com', 'CUSTOMER');
    const id = await idOf('promote@example.com');
    await as(token).get('/admin/users').expect(403);

    await as(adminToken).patch(`/admin/users/${id}`, { role: 'PLATFORM_ADMIN' }).expect(200);
    await as(token).get('/admin/users').expect(200);

    await as(adminToken).patch(`/admin/users/${id}`, { role: 'CUSTOMER' }).expect(200);
    await as(token).get('/admin/users').expect(403);

    expect((await auditFor(id)).map((a) => [a.action, a.before, a.after])).toEqual([
      ['user.role.change', { role: 'CUSTOMER' }, { role: 'PLATFORM_ADMIN' }],
      ['user.role.change', { role: 'PLATFORM_ADMIN' }, { role: 'CUSTOMER' }],
    ]);
  });

  it('records nothing for a change that changes nothing', async () => {
    const id = (await registerUser(app, 'noop@example.com')).auth.user.id;
    await as(adminToken).patch(`/admin/users/${id}`, { role: 'CUSTOMER' }).expect(200);
    expect(await auditFor(id)).toEqual([]);
    await as(adminToken).patch(`/admin/users/${id}`, {}).expect(400);
  });

  it('stops an admin from demoting or suspending themself', async () => {
    for (const change of [{ role: 'STAFF' }, { role: 'CUSTOMER' }, { status: 'SUSPENDED' }]) {
      const res = await as(adminToken).patch(`/admin/users/${adminId}`, change).expect(409);
      expect(res.body).toMatchObject({ code: 'CANNOT_CHANGE_OWN_ACCOUNT' });
    }
    expect(await auditFor(adminId)).toEqual([]);
  });

  it('lets exactly one of two admins demoting each other succeed, leaving one admin', async () => {
    for (let round = 0; round < 5; round++) {
      // Exactly two active platform admins: A and B.
      await sql.query(`UPDATE users SET status = 'SUSPENDED' WHERE role = 'PLATFORM_ADMIN'`);
      const a = await userWithRole(app, db.url, `a-${round}@example.com`, 'PLATFORM_ADMIN');
      const b = await userWithRole(app, db.url, `b-${round}@example.com`, 'PLATFORM_ADMIN');
      const aId = await idOf(`a-${round}@example.com`);
      const bId = await idOf(`b-${round}@example.com`);

      const results = await Promise.all([
        as(a).patch(`/admin/users/${bId}`, { role: 'CUSTOMER' }),
        as(b).patch(`/admin/users/${aId}`, { role: 'CUSTOMER' }),
      ]);
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      // The loser is refused: either it is no longer an admin (403), or the rules saw the
      // other change first (409).
      expect(statuses.filter((s) => s === 403 || s === 409)).toHaveLength(1);

      const { rows } = await sql.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE'`,
      );
      expect(rows[0]!.n).toBe(1);
    }
    // Restore the main admin for the remaining tests.
    await sql.query(`UPDATE users SET status = 'ACTIVE' WHERE id = $1`, [adminId]);
  });
});

describe('theatre staff assignments', () => {
  it('makes a customer staff of a theatre, which takes effect on their current token', async () => {
    const token = await userWithRole(app, db.url, 'new-staff@example.com', 'CUSTOMER');
    const id = await idOf('new-staff@example.com');
    const rename = () => as(token).patch(`/admin/venues/${show.venueId}`, { name: 'Renamed' });
    expect((await rename()).status).toBe(403);

    const assigned = await as(adminToken)
      .post(`/admin/users/${id}/staff-roles`, { venueId: show.venueId, role: 'VENUE_MANAGER' })
      .expect(201);
    const assignmentId = (assigned.body as { id: string }).id;
    // Assigning again is a no-op returning the same assignment.
    await as(adminToken)
      .post(`/admin/users/${id}/staff-roles`, { venueId: show.venueId, role: 'VENUE_MANAGER' })
      .expect(201, { id: assignmentId });

    const detail = adminUserDetailSchema.parse(
      (await as(adminToken).get(`/admin/users/${id}`).expect(200)).body,
    );
    expect(detail.role).toBe('STAFF');
    expect(detail.staffRoles).toEqual([
      expect.objectContaining({ id: assignmentId, venueId: show.venueId, role: 'VENUE_MANAGER' }),
    ]);
    expect((await rename()).status).toBe(200);

    await as(adminToken).delete(`/admin/users/${id}/staff-roles/${assignmentId}`).expect(204);
    await as(adminToken).delete(`/admin/users/${id}/staff-roles/${assignmentId}`).expect(404);
    expect((await rename()).status).toBe(403);

    const audit = await auditFor(id);
    expect(audit.map((a) => a.action)).toEqual(['user.staff.assign', 'user.staff.unassign']);
    expect(audit[0]!.before).toEqual({ role: 'CUSTOMER', assignment: null });
    expect(audit[0]!.after).toMatchObject({
      role: 'STAFF',
      assignment: { id: assignmentId, venueId: show.venueId, role: 'VENUE_MANAGER' },
    });
    expect(audit[1]!.before).toMatchObject({ assignment: { id: assignmentId } });
    expect(audit[1]!.after).toEqual({ assignment: null });
  });

  it('validates the theatre, the role and the account', async () => {
    const id = (await registerUser(app, 'staff-validate@example.com')).auth.user.id;
    const assign = (body: object) => as(adminToken).post(`/admin/users/${id}/staff-roles`, body);
    await assign({ venueId: show.venueId, role: 'JANITOR' }).expect(400);
    const missing = await assign({
      venueId: '0190f0a0-0000-7000-8000-000000000000',
      role: 'SCANNER',
    }).expect(400);
    expect(missing.body.fields).toEqual([
      { path: 'venueId', message: 'This theatre does not exist' },
    ]);
    await as(adminToken)
      .post(`/admin/users/${adminId}/staff-roles`, { venueId: show.venueId, role: 'SCANNER' })
      .expect(400);
    await as(adminToken)
      .post('/admin/users/0190f0a0-0000-7000-8000-000000000000/staff-roles', {
        venueId: show.venueId,
        role: 'SCANNER',
      })
      .expect(404);
    expect(await auditFor(id)).toEqual([]);
  });
});
