import type { INestApplication } from '@nestjs/common';
import { holdSchema, myHoldResponseSchema, seatMapSchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  convertHoldToBooking,
  inReservationTransaction,
  lockHoldForCheckout,
  moveHoldToCheckout,
  releaseHoldForBooking,
} from '../../src/modules/reservations/index.js';
import { DB_POOL } from '../../src/platform/database/database.module.js';
import { bootApp } from '../helpers/app.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  insertBookingRow,
  lapseHold,
  resetHolds,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let alice: ReturnType<typeof holdsApi>;
let bob: ReturnType<typeof holdsApi>;
let aliceId: string;

const version = async () =>
  Number(
    (
      await sql.query<{ v: string }>('SELECT availability_version AS v FROM shows WHERE id = $1', [
        show.showId,
      ])
    ).rows[0]!.v,
  );
const seatRows = async (labels: string[]) =>
  (
    await sql.query<{ label: string; status: string; hold_id: string | null }>(
      `SELECT st.display_label AS label, ss.status::text AS status, ss.hold_id
       FROM show_seats ss JOIN seats st ON st.id = ss.seat_id
       WHERE ss.show_id = $1 AND st.display_label = ANY($2) ORDER BY st.display_label`,
      [show.showId, labels],
    )
  ).rows;
const outbox = async () =>
  (
    await sql.query<{ event_type: string; payload: Record<string, unknown> }>(
      'SELECT event_type, payload FROM outbox_events ORDER BY id',
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  const [a, b] = await createCustomers(app, db.url, 2);
  alice = holdsApi(app, a!.token);
  bob = holdsApi(app, b!.token);
  aliceId = a!.id;
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  await resetHolds(sql, show.showId);
  await sql.query('DELETE FROM outbox_events');
  await sql.query('DELETE FROM idempotency_keys');
});

describe('POST /shows/{id}/holds', () => {
  it('holds every requested seat, bumps the version and writes an outbox event', async () => {
    const before = await version();
    const res = await alice.create(show.showId, [show.seat('B5'), show.seat('B6')]).expect(201);
    const hold = holdSchema.parse(res.body);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(hold).toMatchObject({
      status: 'ACTIVE',
      showId: show.showId,
      availabilityVersion: before + 1,
      extensionsRemaining: 1,
    });
    expect(hold.seatIds).toEqual([show.seat('B5'), show.seat('B6')].sort());
    // Default TTL is the theatre's 8 minutes, measured on the database clock.
    const ttl = (Date.parse(hold.expiresAt) - Date.parse(hold.serverTime)) / 1000;
    expect(ttl).toBeGreaterThan(470);
    expect(ttl).toBeLessThanOrEqual(480);

    expect(await seatRows(['B5', 'B6'])).toEqual([
      { label: 'B5', status: 'HELD', hold_id: hold.holdId },
      { label: 'B6', status: 'HELD', hold_id: hold.holdId },
    ]);
    expect(await outbox()).toEqual([
      {
        event_type: 'seats.changed',
        payload: {
          showId: show.showId,
          version: before + 1,
          changes: hold.seatIds.map((id) => [id, 'H']),
        },
      },
    ]);
    const map = seatMapSchema.parse(
      (await request(app.getHttpServer()).get(`/api/v1/shows/${show.showId}/seat-map`)).body,
    );
    expect(new Map(map.seats).get(show.seat('B5'))).toBe('H');
    expect(map.version).toBe(before + 1);
  });

  it('is all-or-nothing: one taken seat fails the whole request', async () => {
    await alice.create(show.showId, [show.seat('C1')]).expect(201);
    const before = await version();
    const res = await bob.create(show.showId, [show.seat('C1'), show.seat('C2')]).expect(409);
    expect(res.body).toMatchObject({
      code: 'SEAT_UNAVAILABLE',
      detail: 'C1 was just taken by another customer.',
      meta: { unavailableSeatIds: [show.seat('C1')], availabilityVersion: before },
    });
    expect((await seatRows(['C2']))[0]!.status).toBe('AVAILABLE');
    expect(await version()).toBe(before);
  });

  it('requires sign-in and an Idempotency-Key', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/shows/${show.showId}/holds`)
      .set('Idempotency-Key', 'abcdefgh-1')
      .send({ seatIds: [show.seat('A5')] })
      .expect(401);
    const missing = await alice.create(show.showId, [show.seat('A5')], null).expect(400);
    expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const bad = await alice.create(show.showId, [show.seat('A5')], 'no spaces allowed').expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });

  it('validates the seat list', async () => {
    const eleven = ['A', 'B']
      .flatMap((row) => [5, 6, 7, 8, 9, 10].map((n) => show.seat(`${row}${n}`)))
      .slice(0, 11);
    expect((await alice.create(show.showId, eleven).expect(422)).body.code).toBe('TOO_MANY_SEATS');
    expect(
      (await alice.create(show.showId, ['01900000-0000-7000-8000-000000000099']).expect(422)).body,
    ).toMatchObject({ code: 'SEATS_NOT_IN_SHOW' });
    expect(
      (await alice.create(show.showId, [show.seat('A5'), show.seat('A5')]).expect(400)).body.code,
    ).toBe('VALIDATION_FAILED');
    expect((await alice.create(show.showId, []).expect(400)).body.code).toBe('VALIDATION_FAILED');
  });

  it('replays the original hold for a retried request with the same key', async () => {
    const key = 'retry-key-0001';
    const first = await alice.create(show.showId, [show.seat('D7')], key).expect(201);
    const retry = await alice.create(show.showId, [show.seat('D7')], key).expect(201);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.holdId).toBe(first.body.holdId);
    expect(Date.parse(retry.body.serverTime)).toBeGreaterThanOrEqual(
      Date.parse(first.body.serverTime),
    );
    const count = await sql.query(
      'SELECT 1 FROM seat_holds WHERE user_id = $1 AND idempotency_key = $2',
      [aliceId, key],
    );
    expect(count.rowCount).toBe(1);
  });

  it('rejects the same key with a different body (422) and a key still in progress (409)', async () => {
    const key = 'reused-key-0001';
    await alice.create(show.showId, [show.seat('D8')], key).expect(201);
    const reused = await alice.create(show.showId, [show.seat('D9')], key).expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    await sql.query(
      `INSERT INTO idempotency_keys (owner_key, key, request_hash, status, expires_at)
       VALUES ($1, 'running-key-01', $2, 'IN_PROGRESS', now() + interval '1 day')`,
      [`u:${aliceId}`, 'x'.repeat(64)],
    );
    const running = await alice.create(show.showId, [show.seat('D9')], 'running-key-01');
    expect(running.status).toBe(422); // different hash
    await sql.query(
      `UPDATE idempotency_keys SET request_hash = encode(sha256(convert_to($2, 'UTF8')), 'hex')
       WHERE key = 'running-key-01' AND owner_key = $1`,
      [
        `u:${aliceId}`,
        JSON.stringify({ op: 'create-hold', showId: show.showId, seatIds: [show.seat('D9')] }),
      ],
    );
    const inProgress = await alice.create(show.showId, [show.seat('D9')], 'running-key-01');
    expect(inProgress.status).toBe(409);
    expect(inProgress.body.code).toBe('IDEMPOTENCY_IN_PROGRESS');
  });

  it('allows one live hold per customer per show', async () => {
    const first = await alice.create(show.showId, [show.seat('A6')]).expect(201);
    const second = await alice.create(show.showId, [show.seat('A7')]).expect(409);
    expect(second.body).toMatchObject({
      code: 'HOLD_LIMIT_REACHED',
      meta: { existingHoldId: first.body.holdId },
    });
    // Once the first lapses, a new hold may be created (the lapsed one is closed).
    await lapseHold(sql, first.body.holdId as string);
    await alice.create(show.showId, [show.seat('A7')]).expect(201);
    const old = await sql.query('SELECT status::text AS s FROM seat_holds WHERE id = $1', [
      first.body.holdId,
    ]);
    expect(old.rows[0]!.s).toBe('EXPIRED');
  });

  it('takes over seats whose hold has expired, even before the sweeper runs', async () => {
    const first = await alice.create(show.showId, [show.seat('C7'), show.seat('C8')]).expect(201);
    await lapseHold(sql, first.body.holdId as string);
    const second = await bob.create(show.showId, [show.seat('C8')]).expect(201);
    const states = await seatRows(['C7', 'C8']);
    expect(states[1]).toMatchObject({ status: 'HELD', hold_id: second.body.holdId });
    const old = holdSchema.parse((await alice.get(first.body.holdId as string).expect(200)).body);
    expect(old.status).toBe('EXPIRED');
    expect((await alice.extend(old.holdId).expect(409)).body.code).toBe('HOLD_EXPIRED');
    expect(
      (await outbox()).filter((e) => e.event_type === 'hold.expired').map((e) => e.payload),
    ).toEqual([
      {
        holdId: first.body.holdId,
        showId: show.showId,
        releasedSeatIds: [show.seat('C7'), show.seat('C8')].sort(),
      },
    ]);
  });

  it('refuses shows that are not on sale', async () => {
    await sql.query(`UPDATE shows SET status = 'SALES_CLOSED' WHERE id = $1`, [show.showId]);
    try {
      expect((await alice.create(show.showId, [show.seat('A5')]).expect(410)).body.code).toBe(
        'SHOW_NOT_ON_SALE',
      );
    } finally {
      await sql.query(`UPDATE shows SET status = 'ON_SALE' WHERE id = $1`, [show.showId]);
    }
    await alice.create('01900000-0000-7000-8000-000000000099', [show.seat('A5')]).expect(404);
  });

  it('uses the show TTL when it overrides the theatre default', async () => {
    await sql.query('UPDATE shows SET hold_ttl_seconds = 300 WHERE id = $1', [show.showId]);
    try {
      const hold = holdSchema.parse(
        (await alice.create(show.showId, [show.seat('A8')]).expect(201)).body,
      );
      const ttl = (Date.parse(hold.expiresAt) - Date.parse(hold.serverTime)) / 1000;
      expect(ttl).toBeGreaterThan(290);
      expect(ttl).toBeLessThanOrEqual(300);
    } finally {
      await sql.query('UPDATE shows SET hold_ttl_seconds = NULL WHERE id = $1', [show.showId]);
    }
  });
});

describe('reading, changing, extending and releasing a hold', () => {
  it('GET is owner-only, and my-hold finds the live hold', async () => {
    const created = await alice.create(show.showId, [show.seat('B9')]).expect(201);
    const got = holdSchema.parse((await alice.get(created.body.holdId as string).expect(200)).body);
    expect(got).toMatchObject({ holdId: created.body.holdId, status: 'ACTIVE' });
    await bob.get(created.body.holdId as string).expect(404);
    expect(
      myHoldResponseSchema.parse((await alice.mine(show.showId).expect(200)).body).hold,
    ).toMatchObject({ holdId: created.body.holdId });
    expect((await bob.mine(show.showId).expect(200)).body).toEqual({ hold: null });
  });

  it('replaces seats atomically, keeping the expiry', async () => {
    const created = holdSchema.parse(
      (await alice.create(show.showId, [show.seat('B1'), show.seat('B2')]).expect(201)).body,
    );
    const replaced = holdSchema.parse(
      (await alice.replace(created.holdId, [show.seat('B2'), show.seat('B3')]).expect(200)).body,
    );
    expect(replaced.seatIds).toEqual([show.seat('B2'), show.seat('B3')].sort());
    expect(replaced.expiresAt).toBe(created.expiresAt);
    expect(replaced.availabilityVersion).toBe(created.availabilityVersion + 1);
    expect((await seatRows(['B1', 'B2', 'B3'])).map((r) => r.status)).toEqual([
      'AVAILABLE',
      'HELD',
      'HELD',
    ]);
    const delta = (await outbox()).at(-1)!.payload;
    expect(delta.changes).toEqual([
      [show.seat('B1'), 'A'],
      [show.seat('B3'), 'H'],
    ]);

    // A conflict leaves the old hold untouched.
    await bob.create(show.showId, [show.seat('B4')]).expect(201);
    const conflict = await alice.replace(created.holdId, [show.seat('B3'), show.seat('B4')]);
    expect(conflict.status).toBe(409);
    expect(conflict.body.meta.unavailableSeatIds).toEqual([show.seat('B4')]);
    expect((await seatRows(['B2', 'B3'])).map((r) => r.hold_id)).toEqual([
      created.holdId,
      created.holdId,
    ]);
    // Same set again: no change, no version bump.
    const same = holdSchema.parse(
      (await alice.replace(created.holdId, [show.seat('B3'), show.seat('B2')]).expect(200)).body,
    );
    expect(same.availabilityVersion).toBe(replaced.availabilityVersion + 1); // bob's hold
    await bob.replace(created.holdId, [show.seat('B5')]).expect(404);
  });

  it('extends once by 2 minutes, then refuses', async () => {
    const created = holdSchema.parse(
      (await alice.create(show.showId, [show.seat('C3')]).expect(201)).body,
    );
    const extended = holdSchema.parse((await alice.extend(created.holdId).expect(200)).body);
    expect(Date.parse(extended.expiresAt) - Date.parse(created.expiresAt)).toBe(120_000);
    expect(extended.extensionsRemaining).toBe(0);
    const again = await alice.extend(created.holdId).expect(409);
    expect(again.body.code).toBe('EXTENSION_LIMIT');
    const held = await sql.query<{ same: boolean }>(
      `SELECT ss.held_until = h.expires_at AS same FROM show_seats ss JOIN seat_holds h ON h.id = ss.hold_id
       WHERE h.id = $1`,
      [created.holdId],
    );
    expect(held.rows[0]!.same).toBe(true);
    await bob.extend(created.holdId).expect(404);
  });

  it('never extends beyond 20 minutes after creation', async () => {
    const created = holdSchema.parse(
      (await alice.create(show.showId, [show.seat('C4')]).expect(201)).body,
    );
    await sql.query(
      `UPDATE seat_holds SET created_at = now() - interval '19 minutes', expires_at = now() + interval '30 seconds' WHERE id = $1`,
      [created.holdId],
    );
    await sql.query(
      `UPDATE show_seats SET held_until = now() + interval '30 seconds' WHERE hold_id = $1`,
      [created.holdId],
    );
    const extended = holdSchema.parse((await alice.extend(created.holdId).expect(200)).body);
    const cap = await sql.query<{ ok: boolean }>(
      `SELECT expires_at = created_at + interval '20 minutes' AS ok FROM seat_holds WHERE id = $1`,
      [created.holdId],
    );
    expect(cap.rows[0]!.ok).toBe(true);
    expect(extended.extensionsRemaining).toBe(0);
  });

  it('releases immediately and idempotently', async () => {
    const created = holdSchema.parse(
      (await alice.create(show.showId, [show.seat('D1'), show.seat('D2')]).expect(201)).body,
    );
    await bob.release(created.holdId).expect(404);
    await alice.release(created.holdId).expect(204);
    await alice.release(created.holdId).expect(204);
    expect((await seatRows(['D1', 'D2'])).map((r) => r.status)).toEqual(['AVAILABLE', 'AVAILABLE']);
    expect((await alice.get(created.holdId).expect(200)).body.status).toBe('RELEASED');
    expect((await outbox()).at(-1)!.payload).toMatchObject({
      version: created.availabilityVersion + 1,
      changes: created.seatIds.map((id) => [id, 'A']),
    });
    // Released seats can be held again straight away, by anyone.
    await bob.create(show.showId, [show.seat('D1')]).expect(201);
  });
});

describe('database guards', () => {
  it('rejects a seat pointing at a hold that does not exist, and two live holds per owner', async () => {
    const code = async (query: Promise<unknown>) =>
      query.then(
        () => undefined,
        (error: { code?: string }) => error.code,
      );
    expect(
      await code(
        sql.query(
          `UPDATE show_seats SET status = 'HELD', hold_id = '01900000-0000-7000-8000-000000000001',
             held_until = now() + interval '1 minute' WHERE show_id = $1 AND seat_id = $2`,
          [show.showId, show.seat('A9')],
        ),
      ),
    ).toBe('23503');
    const insert = () =>
      sql.query(
        `INSERT INTO seat_holds (show_id, user_id, seat_count, expires_at, idempotency_key)
         VALUES ($1, $2, 1, now() + interval '1 minute', gen_random_uuid()::text)`,
        [show.showId, aliceId],
      );
    await insert();
    expect(await code(insert())).toBe('23505');
    await resetHolds(sql, show.showId);
  });
});

describe('Phase 7 facade', () => {
  it('converts a hold into booked seats and publishes the change', async () => {
    const created = holdSchema.parse(
      (await alice.create(show.showId, [show.seat('A10'), show.seat('A11')]).expect(201)).body,
    );
    const pool = app.get<pg.Pool>(DB_POOL);
    // A real booking row: show_seats.booking_id has a foreign key since Phase 7b.
    const bookingId = await insertBookingRow(sql, show.showId);
    const result = await inReservationTransaction(pool, async (client) => {
      const locked = await lockHoldForCheckout(client, { holdId: created.holdId, userId: aliceId });
      expect(locked.seats.map((s) => s.label).sort()).toEqual(['A10', 'A11']);
      await moveHoldToCheckout(client, {
        holdId: created.holdId,
        paymentDeadline: new Date(Date.now() + 7 * 60_000),
        graceSeconds: 120,
      });
      return convertHoldToBooking(client, { holdId: created.holdId, bookingId });
    });
    expect(result.seatIds).toEqual(created.seatIds);
    expect((await seatRows(['A10', 'A11'])).map((r) => r.status)).toEqual(['BOOKED', 'BOOKED']);
    expect((await outbox()).at(-1)!.payload).toMatchObject({
      changes: created.seatIds.map((id) => [id, 'B']),
    });
    // A converted hold cannot be released by the facade or the API.
    await inReservationTransaction(pool, (client) =>
      releaseHoldForBooking(client, { holdId: created.holdId, reason: 'USER' }),
    );
    await alice.release(created.holdId).expect(204);
    expect((await seatRows(['A10'])).map((r) => r.status)).toEqual(['BOOKED']);
    await sql.query(
      `UPDATE show_seats SET status = 'AVAILABLE', booking_id = NULL WHERE show_id = $1 AND status = 'BOOKED'`,
      [show.showId],
    );
  });
});
