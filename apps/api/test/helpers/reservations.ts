import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { TokenService } from '../../src/platform/auth/token.service.js';
import { adminApi, localDate, publishSimpleLayout, userWithRole } from './catalog-fixtures.js';

export interface OnSaleShow {
  showId: string;
  layoutId: string;
  hallId: string;
  movieId: string;
  venueId: string;
  /** Seat id by label (A1 … D16). */
  seat: (label: string) => string;
  admin: ReturnType<typeof adminApi>;
}

/**
 * A theatre with one published 64-seat hall (rows A–D, 4 + 8 + 4 seats) and one show on
 * sale three days from now. `startHour` lets a file create several shows.
 */
export async function createOnSaleShow(
  app: INestApplication,
  databaseUrl: string,
  options: { holdTtlSeconds?: number } = {},
): Promise<OnSaleShow> {
  const admin = adminApi(
    app,
    await userWithRole(app, databaseUrl, `admin-${randomUUID()}@example.com`, 'PLATFORM_ADMIN'),
  );
  const city = await admin.create('/cities', {
    name: `City ${randomUUID().slice(0, 6)}`,
    region: 'MH',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });
  const venueId = await admin.create('/venues', {
    cityId: city,
    name: `Galaxy ${randomUUID().slice(0, 6)}`,
    addressLine1: 'Road',
    postalCode: '411001',
    currency: 'INR',
    status: 'ACTIVE',
  });
  const hallId = await admin.create(`/venues/${venueId}/halls`, {
    name: 'Audi 1',
    formats: ['2D'],
  });
  const regular = await admin.create(`/venues/${venueId}/seat-categories`, {
    code: 'REGULAR',
    name: 'Regular',
    colorHex: '#B9B0C4',
  });
  const layoutId = await publishSimpleLayout(admin, hallId);
  const movieId = await admin.create('/events', {
    title: 'Film',
    synopsis: 'S.',
    durationMinutes: 100,
    language: 'English',
    status: 'PUBLISHED',
  });
  const showId = await admin.create('/shows', {
    eventId: movieId,
    hallId,
    startsAt: `${localDate('Asia/Kolkata', 3)}T14:00:00+05:30`,
    format: '2D',
    prices: [{ categoryId: regular, amountMinor: 20000 }],
  });
  const opened = await admin.post(`/shows/${showId}/open-sales`);
  if (opened.status !== 200) throw new Error(`open-sales → ${opened.status}`);

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    if (options.holdTtlSeconds !== undefined) {
      await client.query('UPDATE shows SET hold_ttl_seconds = $2 WHERE id = $1', [
        showId,
        options.holdTtlSeconds,
      ]);
    }
    const { rows } = await client.query<{ id: string; display_label: string }>(
      'SELECT id, display_label FROM seats WHERE layout_id = $1',
      [layoutId],
    );
    const byLabel = new Map(rows.map((r) => [r.display_label, r.id]));
    const seat = (label: string) => {
      const id = byLabel.get(label);
      if (!id) throw new Error(`No seat ${label}`);
      return id;
    };
    return { showId, layoutId, hallId, movieId, venueId, seat, admin };
  } finally {
    await client.end();
  }
}

/**
 * Creates customers directly in the database and signs access tokens for them, so race
 * tests can have 100 distinct owners without 100 password hashes.
 */
export async function createCustomers(
  app: INestApplication,
  databaseUrl: string,
  count: number,
): Promise<{ id: string; token: string }[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name)
       SELECT 'customer-' || gen_random_uuid() || '@example.com', 'Customer ' || n
       FROM generate_series(1, $1) AS n
       RETURNING id`,
      [count],
    );
    const tokens = app.get(TokenService);
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        token: await tokens.signAccessToken({
          id: r.id,
          role: 'CUSTOMER',
          sessionId: randomUUID(),
        }),
      })),
    );
  } finally {
    await client.end();
  }
}

/** Thin HTTP client for the holds API as one customer. */
export function holdsApi(app: INestApplication, token: string) {
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  const server = () => request(app.getHttpServer());
  return {
    create: (showId: string, seatIds: string[], key: string | null = randomUUID()) => {
      const r = auth(server().post(`/api/v1/shows/${showId}/holds`));
      return (key === null ? r : r.set('Idempotency-Key', key)).send({ seatIds });
    },
    get: (holdId: string) => auth(server().get(`/api/v1/holds/${holdId}`)),
    mine: (showId: string) => auth(server().get(`/api/v1/shows/${showId}/my-hold`)),
    replace: (holdId: string, seatIds: string[]) =>
      auth(server().put(`/api/v1/holds/${holdId}/seats`)).send({ seatIds }),
    extend: (holdId: string) => auth(server().post(`/api/v1/holds/${holdId}/extend`)),
    release: (holdId: string) => auth(server().delete(`/api/v1/holds/${holdId}`)),
  };
}

/**
 * Puts seats into a real, consistent hold directly in the database (for tests of readers
 * such as the seat map). Each call creates its own owner, so holds never collide.
 * `expired` creates a hold whose time has run out but that the sweeper has not seen yet.
 */
export async function holdSeatsDirectly(
  client: pg.Client,
  showId: string,
  seatIds: string[],
  options: { expired?: boolean } = {},
): Promise<string> {
  const { rows: users } = await client.query<{ id: string }>(
    `INSERT INTO users (email, full_name)
     VALUES ('holder-' || gen_random_uuid() || '@example.com', 'Holder') RETURNING id`,
  );
  const expiry = options.expired ? `now() - interval '1 second'` : `now() + interval '5 minutes'`;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO seat_holds (show_id, user_id, seat_count, expires_at, idempotency_key)
     VALUES ($1, $2, $3, ${expiry}, gen_random_uuid()::text) RETURNING id`,
    [showId, users[0]!.id, seatIds.length],
  );
  const holdId = rows[0]!.id;
  await client.query(
    `INSERT INTO seat_hold_items (hold_id, show_id, seat_id) SELECT $1, $2, unnest($3::uuid[])`,
    [holdId, showId, seatIds],
  );
  await client.query(
    `UPDATE show_seats ss SET status = 'HELD', hold_id = h.id, held_until = h.expires_at
     FROM seat_holds h WHERE h.id = $1 AND ss.show_id = $2 AND ss.seat_id = ANY($3::uuid[])`,
    [holdId, showId, seatIds],
  );
  return holdId;
}

/** Ends every hold on a show and frees its seats (test reset between cases). */
export async function resetHolds(client: pg.Client, showId: string): Promise<void> {
  await client.query(
    `UPDATE show_seats SET status = 'AVAILABLE', hold_id = NULL, held_until = NULL
     WHERE show_id = $1 AND status = 'HELD'`,
    [showId],
  );
  await client.query(
    `UPDATE seat_holds SET status = 'RELEASED', released_at = now(), release_reason = 'USER'
     WHERE show_id = $1 AND status IN ('ACTIVE', 'CHECKOUT')`,
    [showId],
  );
}

/** Makes a hold (and its seats) lapse `secondsAgo` seconds ago. */
export async function lapseHold(client: pg.Client, holdId: string, secondsAgo = 1): Promise<void> {
  await client.query(
    `UPDATE seat_holds SET expires_at = now() - make_interval(secs => $2) WHERE id = $1`,
    [holdId, secondsAgo],
  );
  await client.query(
    `UPDATE show_seats ss SET held_until = h.expires_at FROM seat_holds h
     WHERE h.id = $1 AND ss.hold_id = h.id AND ss.status = 'HELD'`,
    [holdId],
  );
}
