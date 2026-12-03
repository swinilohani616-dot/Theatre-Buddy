import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createHold,
  extendHold,
  findInvariantViolations,
  sweepExpiredHolds,
} from '../../src/modules/reservations/index.js';
import { DomainError } from '../../src/platform/http/domain-error.js';
import { bootApp } from '../helpers/app.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  resetHolds,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

/**
 * Race tests against real PostgreSQL (docs/07 §10). They run the real use cases on a real
 * connection pool; nothing is mocked or serialised by the test.
 */

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let pool: pg.Pool;
let show: OnSaleShow;
let customers: { id: string; token: string }[];

const codeOf = (error: unknown) =>
  error instanceof DomainError ? error.code : `UNEXPECTED: ${String(error)}`;

beforeAll(async () => {
  db = await createTestDatabase();
  // A pool larger than the default so that 100 requests really contend in PostgreSQL.
  app = await bootApp(db.url, { DATABASE_POOL_MAX: '30' });
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  pool = new pg.Pool({ connectionString: db.url, max: 20 });
  show = await createOnSaleShow(app, db.url);
  customers = await createCustomers(app, db.url, 100);
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  await resetHolds(sql, show.showId);
});

async function liveHoldsBySeat(): Promise<Map<string, number>> {
  const { rows } = await sql.query<{ seat_id: string; n: number }>(
    `SELECT i.seat_id, count(*)::int AS n
     FROM seat_holds h JOIN seat_hold_items i ON i.hold_id = h.id AND i.removed_at IS NULL
     WHERE h.show_id = $1 AND h.status = 'ACTIVE' AND h.expires_at > now()
     GROUP BY i.seat_id`,
    [show.showId],
  );
  return new Map(rows.map((r) => [r.seat_id, r.n]));
}

describe('same-seat race', () => {
  it('100 concurrent requests for one seat: exactly one wins, 99 get SEAT_UNAVAILABLE', async () => {
    const seat = show.seat('C9');
    const responses = await Promise.all(
      customers.map((c) => holdsApi(app, c.token).create(show.showId, [seat])),
    );
    const statuses = responses.map((r) => r.status);
    const codes = responses.filter((r) => r.status !== 201).map((r) => r.body.code as string);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(codes).toHaveLength(99);
    expect(new Set(codes)).toEqual(new Set(['SEAT_UNAVAILABLE']));
    expect(statuses.some((s) => s >= 500)).toBe(false);

    const winner = responses.find((r) => r.status === 201)!.body.holdId as string;
    const row = await sql.query<{ hold_id: string; status: string }>(
      `SELECT hold_id, status::text AS status FROM show_seats WHERE show_id = $1 AND seat_id = $2`,
      [show.showId, seat],
    );
    expect(row.rows[0]).toEqual({ hold_id: winner, status: 'HELD' });
    const holds = await sql.query(
      `SELECT 1 FROM seat_holds WHERE show_id = $1 AND status = 'ACTIVE'`,
      [show.showId],
    );
    expect(holds.rowCount).toBe(1);
    expect(await findInvariantViolations(sql)).toEqual([]);
  });
});

describe('overlap race', () => {
  it('(A,B), (B,C), (C,A) concurrently, 1,000 times: no deadlocks, no seat in two holds', async () => {
    const [a, b, c] = ['D5', 'D6', 'D7'].map((label) => show.seat(label)) as [
      string,
      string,
      string,
    ];
    const sets = [
      [a, b],
      [b, c],
      [c, a],
    ];
    const outcomes = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      const results = await Promise.allSettled(
        sets.map((seatIds, k) =>
          createHold(pool, {
            showId: show.showId,
            userId: customers[k]!.id,
            seatIds,
            idempotencyKey: randomUUID(),
          }),
        ),
      );
      const wins = results.filter((r) => r.status === 'fulfilled').length;
      for (const r of results) {
        const key = r.status === 'fulfilled' ? 'OK' : codeOf(r.reason);
        outcomes.set(key, (outcomes.get(key) ?? 0) + 1);
      }
      // Any two of the three sets overlap, so exactly one can win each round.
      expect(wins).toBe(1);
      const perSeat = await liveHoldsBySeat();
      expect([...perSeat.values()].every((n) => n === 1)).toBe(true);
      await resetHolds(sql, show.showId);
    }
    expect(outcomes.get('OK')).toBe(1000);
    expect([...outcomes.keys()].sort()).toEqual(['OK', 'SEAT_UNAVAILABLE']);
    expect(await findInvariantViolations(sql)).toEqual([]);
  }, 120_000);

  it('random overlapping requests from many customers never double-hold a seat', async () => {
    const labels = ['A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12'];
    const seats = labels.map((l) => show.seat(l));
    for (let round = 0; round < 50; round++) {
      await Promise.allSettled(
        customers.slice(0, 20).map((c, k) => {
          const start = (round + k * 3) % seats.length;
          const count = 1 + ((round + k) % 3);
          const seatIds = Array.from(
            { length: count },
            (_, j) => seats[(start + j) % seats.length]!,
          );
          return createHold(pool, {
            showId: show.showId,
            userId: c.id,
            seatIds,
            idempotencyKey: randomUUID(),
          });
        }),
      );
      const perSeat = await liveHoldsBySeat();
      expect([...perSeat.values()].every((n) => n === 1)).toBe(true);
      expect(await findInvariantViolations(sql)).toEqual([]);
      await resetHolds(sql, show.showId);
    }
  }, 60_000);
});

describe('one live hold per customer per show', () => {
  it('5 concurrent requests from one customer for different seats: one hold', async () => {
    const owner = customers[0]!;
    const labels = ['B1', 'B2', 'B3', 'B4', 'B5'];
    const results = await Promise.allSettled(
      labels.map((label) =>
        createHold(pool, {
          showId: show.showId,
          userId: owner.id,
          seatIds: [show.seat(label)],
          idempotencyKey: randomUUID(),
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const codes = results.flatMap((r) => (r.status === 'rejected' ? [codeOf(r.reason)] : []));
    expect(new Set(codes)).toEqual(new Set(['HOLD_LIMIT_REACHED']));
    const { rowCount } = await sql.query(
      `SELECT 1 FROM seat_holds WHERE show_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [show.showId, owner.id],
    );
    expect(rowCount).toBe(1);
  });
});

describe('idempotent retries', () => {
  it('10 concurrent retries with one key create one hold', async () => {
    const owner = customers[1]!;
    const key = randomUUID();
    const api = holdsApi(app, owner.token);
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => api.create(show.showId, [show.seat('C1')], key)),
    );
    const created = responses.filter((r) => r.status === 201);
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(new Set(created.map((r) => r.body.holdId as string)).size).toBe(1);
    for (const r of responses.filter((x) => x.status !== 201)) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('IDEMPOTENCY_IN_PROGRESS');
    }
    const { rowCount } = await sql.query(`SELECT 1 FROM seat_holds WHERE idempotency_key = $1`, [
      key,
    ]);
    expect(rowCount).toBe(1);
    // After it completes, a retry (e.g. the response was lost) returns the same hold.
    const retry = await api.create(show.showId, [show.seat('C1')], key).expect(201);
    expect(retry.body.holdId).toBe(created[0]!.body.holdId);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    const different = await api.create(show.showId, [show.seat('C2')], key);
    expect(different.status).toBe(422);
  });
});

describe('sweeper versus extend', () => {
  /** Creates a hold for `owner` that expires `ms` milliseconds from now. */
  async function holdExpiringIn(owner: { id: string }, label: string, ms: number) {
    const { hold } = await createHold(pool, {
      showId: show.showId,
      userId: owner.id,
      seatIds: [show.seat(label)],
      idempotencyKey: randomUUID(),
    });
    await sql.query(
      `UPDATE seat_holds SET expires_at = clock_timestamp() + make_interval(secs => $2) WHERE id = $1`,
      [hold.holdId, ms / 1000],
    );
    await sql.query(
      `UPDATE show_seats ss SET held_until = h.expires_at FROM seat_holds h
       WHERE h.id = $1 AND ss.hold_id = h.id`,
      [hold.holdId],
    );
    return hold.holdId;
  }
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const state = async (holdId: string) =>
    (
      await sql.query<{ hold: string; seat: string | null }>(
        `SELECT h.status::text AS hold,
                (SELECT ss.status::text FROM show_seats ss WHERE ss.hold_id = h.id LIMIT 1) AS seat
         FROM seat_holds h WHERE h.id = $1`,
        [holdId],
      )
    ).rows[0]!;

  it('extension first: the hold is extended and the sweeper leaves it alone', async () => {
    const owner = customers[2]!;
    const holdId = await holdExpiringIn(owner, 'D10', 1500);
    // A barrier transaction holds the seat lock, so extend has checked the hold (still
    // live) and is waiting for the seats while the hold's time runs out.
    const barrier = new pg.Client({ connectionString: db.url });
    await barrier.connect();
    await barrier.query('BEGIN');
    await barrier.query(`SELECT 1 FROM show_seats WHERE hold_id = $1 FOR UPDATE`, [holdId]);
    const extending = extendHold(pool, { holdId, userId: owner.id });
    await sleep(1700); // now expired by the clock
    const sweep = await sweepExpiredHolds(pool); // skips the locked rows
    expect(sweep.releasedSeats).toBe(0);
    await barrier.query('COMMIT');
    await barrier.end();
    const extended = await extending;
    expect(extended.status).toBe('ACTIVE');
    await sweepExpiredHolds(pool);
    expect(await state(holdId)).toEqual({ hold: 'ACTIVE', seat: 'HELD' });
    expect(await findInvariantViolations(sql)).toEqual([]);
  });

  it('sweeper first: the seats are released and the extension gets HOLD_EXPIRED', async () => {
    const owner = customers[3]!;
    const holdId = await holdExpiringIn(owner, 'D11', 1500);
    // The barrier holds the hold row, so extend starts (before expiry) and waits on it.
    const barrier = new pg.Client({ connectionString: db.url });
    await barrier.connect();
    await barrier.query('BEGIN');
    await barrier.query(`SELECT 1 FROM seat_holds WHERE id = $1 FOR UPDATE`, [holdId]);
    const extending = extendHold(pool, { holdId, userId: owner.id }).then(
      () => 'EXTENDED',
      (error: unknown) => codeOf(error),
    );
    await sleep(1700);
    const sweep = await sweepExpiredHolds(pool); // releases the seats; skips the locked hold row
    expect(sweep.releasedSeats).toBe(1);
    await barrier.query('COMMIT');
    await barrier.end();
    expect(await extending).toBe('HOLD_EXPIRED');
    await sweepExpiredHolds(pool); // now marks the hold EXPIRED too
    expect(await state(holdId)).toEqual({ hold: 'EXPIRED', seat: null });
    expect(await findInvariantViolations(sql)).toEqual([]);
  });
});
