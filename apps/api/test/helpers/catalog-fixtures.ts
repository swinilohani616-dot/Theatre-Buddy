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

/**
 * A small, valid hall: 4 rows (A–D) of 4 + 8 + 4 seats with two aisles and a rake.
 * The middle block uses the second category when given.
 */
export function simpleSpec(categories: [string, string?] = ['REGULAR'], unsellable: number[] = []) {
  const [side, middle = side] = categories;
  return {
    hall: { widthM: 16, depthM: 14, heightM: 8 },
    screen: { widthM: 10, heightM: 4.2, bottomElevationM: 1 },
    sections: [
      {
        code: 'MAIN',
        name: 'Main',
        firstRowDistanceM: 4,
        rowPitchM: 1,
        seatWidthM: 0.55,
        riserM: 0.35,
        rows: ['A', 'B', 'C', 'D'].map((label) => ({
          label,
          blocks: [
            { seats: 4, category: side },
            { seats: 8, category: middle },
            { seats: 4, category: side },
          ],
          ...(label === 'A' && { unsellableSeats: unsellable }),
        })),
      },
    ],
  };
}

/** Creates and publishes `simpleSpec` for a hall; returns the layout id. */
export async function publishSimpleLayout(
  admin: ReturnType<typeof adminApi>,
  hallId: string,
  categories: [string, string?] = ['REGULAR'],
  unsellable: number[] = [],
): Promise<string> {
  const id = await admin.create(`/halls/${hallId}/layouts`, {
    spec: simpleSpec(categories, unsellable),
  });
  const res = await admin.post(`/layouts/${id}/publish`);
  if (res.status !== 200) throw new Error(`publish → ${res.status}: ${JSON.stringify(res.body)}`);
  return id;
}
