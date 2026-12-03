import type { INestApplication } from '@nestjs/common';
import { authResponseSchema, problemSchema, userSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootApp, CSRF, PASSWORD, refreshCookie, registerUser } from '../helpers/app.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let counter = 0;
const uniqueEmail = () => `user${++counter}-${Date.now()}@example.com`;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /auth/register', () => {
  it('creates the account, returns an access token and sets a locked-down refresh cookie', async () => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email: 'Asha@Example.com', password: PASSWORD, fullName: 'Asha Rao' })
      .expect(201);

    const body = authResponseSchema.parse(res.body);
    expect(body.user).toMatchObject({
      email: 'Asha@Example.com',
      fullName: 'Asha Rao',
      role: 'CUSTOMER',
    });
    expect(body.expiresIn).toBe(900);
    expect(res.headers['cache-control']).toBe('no-store');

    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('tb_rt='),
    )!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

    const { rows } = await sql.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE email = $1',
      ['asha@example.com'],
    );
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  });

  it('rejects a duplicate email regardless of case', async () => {
    await registerUser(app, 'dup@example.com');
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email: 'DUP@example.com', password: PASSWORD, fullName: 'Other' })
      .expect(409);
    expect(problemSchema.parse(res.body)).toMatchObject({
      code: 'EMAIL_TAKEN',
      fields: [{ path: 'email' }],
    });
  });

  it('enforces the password policy on the server', async () => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email: uniqueEmail(), password: 'password123', fullName: 'Weak' })
      .expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', fields: [{ path: 'password' }] });
  });
});

describe('POST /auth/login', () => {
  it('signs in with the right password', async () => {
    const email = uniqueEmail();
    await registerUser(app, email);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect(authResponseSchema.parse(res.body).user.email).toBe(email);
    expect(refreshCookie(res)).toBeDefined();
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    const email = uniqueEmail();
    await registerUser(app, email);
    const wrong = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password-1' });
    const unknown = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password-1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const strip = ({ requestId: _ignored, ...rest }: Record<string, unknown>) => rest;
    expect(strip(wrong.body as Record<string, unknown>)).toEqual(
      strip(unknown.body as Record<string, unknown>),
    );
    expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('locks the account after 10 failed attempts, even for the right password', async () => {
    const email = uniqueEmail();
    await registerUser(app, email);
    for (let attempt = 1; attempt <= 9; attempt++) {
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'not-it-at-all' })
        .expect(401);
    }
    const tenth = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'not-it-at-all' });
    expect(tenth.status).toBe(423);
    expect(tenth.body).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      meta: { retryAfterSeconds: expect.any(Number) },
    });

    await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(423);

    // Once the lock expires, the right password works again and the counter resets.
    await sql.query(
      `UPDATE users SET locked_until = now() - interval '1 second' WHERE email = $1`,
      [email],
    );
    await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    const { rows } = await sql.query<{ failed_login_count: number; locked_until: Date | null }>(
      'SELECT failed_login_count, locked_until FROM users WHERE email = $1',
      [email],
    );
    expect(rows[0]).toEqual({ failed_login_count: 0, locked_until: null });
  });

  it('only reveals a suspension to someone who knows the password', async () => {
    const email = uniqueEmail();
    const { cookie } = await registerUser(app, email);
    await sql.query(`UPDATE users SET status = 'SUSPENDED' WHERE email = $1`, [email]);

    const wrong = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'not-it-at-all' });
    expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const right = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(right.status).toBe(403);
    expect(right.body).toMatchObject({ code: 'ACCOUNT_SUSPENDED' });

    // Existing sessions stop refreshing too.
    const refresh = await http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie);
    expect(refresh.body).toMatchObject({ code: 'SESSION_REVOKED' });
  });
});

describe('GET and PATCH /me', () => {
  it('requires a valid access token', async () => {
    const missing = await http().get('/api/v1/me').expect(401);
    expect(missing.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    await http().get('/api/v1/me').set('Authorization', 'Bearer not.a.jwt').expect(401);
  });

  it('returns and updates the profile', async () => {
    const { auth } = await registerUser(app, uniqueEmail());
    const bearer = `Bearer ${auth.accessToken}`;
    const me = await http().get('/api/v1/me').set('Authorization', bearer).expect(200);
    expect(userSchema.parse(me.body).id).toBe(auth.user.id);

    const updated = await http()
      .patch('/api/v1/me')
      .set('Authorization', bearer)
      .send({ fullName: 'Asha R.', phone: '+919800000001' })
      .expect(200);
    expect(updated.body).toMatchObject({ fullName: 'Asha R.', phone: '+919800000001' });

    const cleared = await http()
      .patch('/api/v1/me')
      .set('Authorization', bearer)
      .send({ phone: null })
      .expect(200);
    expect(cleared.body).toMatchObject({ phone: null });

    await http()
      .patch('/api/v1/me')
      .set('Authorization', bearer)
      .send({ phone: '123' })
      .expect(400);
  });

  it('cannot change role or email through the profile endpoint', async () => {
    const { auth } = await registerUser(app, uniqueEmail());
    const res = await http()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ fullName: 'Sneaky', role: 'PLATFORM_ADMIN', email: 'admin@example.com' })
      .expect(200);
    expect(res.body).toMatchObject({
      fullName: 'Sneaky',
      role: 'CUSTOMER',
      email: auth.user.email,
    });
  });

  it('reports TOKEN_EXPIRED once the access token is older than its lifetime', async () => {
    const { auth } = await registerUser(app, uniqueEmail());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 16 * 60 * 1000);
    const res = await http().get('/api/v1/me').set('Authorization', `Bearer ${auth.accessToken}`);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'TOKEN_EXPIRED' });
  });
});

describe('POST /auth/refresh', () => {
  it('requires the anti-CSRF header', async () => {
    const { cookie } = await registerUser(app, uniqueEmail());
    await http().post('/api/v1/auth/refresh').set('Cookie', cookie).expect(403);
  });

  it('rotates the refresh token and issues a working access token', async () => {
    const { cookie } = await registerUser(app, uniqueEmail());
    const res = await http()
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', cookie)
      .expect(200);
    const next = refreshCookie(res);
    expect(next).toBeDefined();
    expect(next).not.toBe(cookie);
    const { accessToken } = authResponseSchema.parse(res.body);
    await http().get('/api/v1/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
  });

  it('tolerates two tabs refreshing with the same cookie at the same moment', async () => {
    const { cookie } = await registerUser(app, uniqueEmail());
    const [a, b] = await Promise.all([
      http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie),
      http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
  });

  it('treats replay of an old token as theft and ends the whole session family', async () => {
    const { cookie: original } = await registerUser(app, uniqueEmail());
    const first = await http()
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', original)
      .expect(200);
    const current = refreshCookie(first)!;

    // Pretend the original was rotated long ago (outside the race grace window).
    const token = decodeURIComponent(original.slice('tb_rt='.length));
    await sql.query(
      `UPDATE refresh_sessions SET rotated_at = now() - interval '5 minutes'
       WHERE token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`,
      [token],
    );

    const replay = await http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', original);
    expect(replay.status).toBe(401);
    expect(replay.body).toMatchObject({ code: 'SESSION_REVOKED' });
    expect(refreshCookie(replay)).toBeUndefined(); // cookie cleared

    // The legitimate newest token is revoked too: the attacker gains nothing by racing.
    const legit = await http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', current);
    expect(legit.body).toMatchObject({ code: 'SESSION_REVOKED' });
  });

  it('rejects unknown and missing cookies', async () => {
    const unknown = await http()
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', 'tb_rt=forged');
    expect(unknown.body).toMatchObject({ code: 'REFRESH_INVALID' });
    const missing = await http().post('/api/v1/auth/refresh').set(CSRF);
    expect(missing.body).toMatchObject({ code: 'REFRESH_INVALID' });
  });
});

describe('POST /auth/logout', () => {
  it('ends the session and clears the cookie, and is idempotent', async () => {
    const { cookie } = await registerUser(app, uniqueEmail());
    const res = await http()
      .post('/api/v1/auth/logout')
      .set(CSRF)
      .set('Cookie', cookie)
      .expect(204);
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/^tb_rt=;/);

    const after = await http().post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie);
    expect(after.body).toMatchObject({ code: 'SESSION_REVOKED' });

    await http().post('/api/v1/auth/logout').set(CSRF).set('Cookie', cookie).expect(204);
    await http().post('/api/v1/auth/logout').set(CSRF).expect(204);
  });
});

describe('rate limiting', () => {
  let limited: INestApplication;

  beforeAll(async () => {
    limited = await bootApp(db.url, { RATE_LIMIT_ENABLED: 'true' });
  });

  afterAll(async () => {
    await limited?.close();
  });

  it('limits registrations per IP with a Retry-After header', async () => {
    const server = limited.getHttpServer();
    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/api/v1/auth/register')
        .send({ email: uniqueEmail(), password: PASSWORD, fullName: 'R' })
        .expect(201);
    }
    const blocked = await request(server)
      .post('/api/v1/auth/register')
      .send({ email: uniqueEmail(), password: PASSWORD, fullName: 'R' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});
