import type { INestApplication } from '@nestjs/common';
import { authResponseSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { PASSWORD, registerUser } from './app.js';

/** Registers a user, sets their role directly in the database, and signs in again. */
export async function userWithRole(
  app: INestApplication,
  databaseUrl: string,
  email: string,
  role: 'CUSTOMER' | 'STAFF' | 'PLATFORM_ADMIN',
): Promise<string> {
  await registerUser(app, email);
  if (role !== 'CUSTOMER') {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    await client.query('UPDATE users SET role = $1 WHERE email = $2', [role, email]);
    await client.end();
  }
  return signIn(app, email);
}

export async function signIn(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  return authResponseSchema.parse(res.body).accessToken;
}

/** Thin authenticated client for admin calls in tests. */
export function adminApi(app: INestApplication, token: string) {
  const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => {
    const agent = request(app.getHttpServer());
    return agent[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`).send(body);
  };
  return {
    post: (path: string, body?: object) => send('post', path, body),
    patch: (path: string, body: object) => send('patch', path, body),
    put: (path: string, body: object) => send('put', path, body),
    delete: (path: string) => send('delete', path),
    /** POST that must succeed; returns the created id. */
    create: async (path: string, body: object): Promise<string> => {
      const res = await send('post', path, body);
      if (res.status !== 201) {
        throw new Error(`POST ${path} → ${res.status}: ${JSON.stringify(res.body)}`);
      }
      return (res.body as { id: string }).id;
    },
  };
}

/** A calendar date `days` from now in a time zone, as YYYY-MM-DD. */
export function localDate(timeZone: string, days: number): string {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
