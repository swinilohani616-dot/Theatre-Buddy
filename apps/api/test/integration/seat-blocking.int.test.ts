import type { INestApplication } from '@nestjs/common';
import { seatMapSchema, showOccupancySchema } from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditActions, bookAndPay, opsApi } from '../helpers/admin-operations.js';
import { bootApp } from '../helpers/app.js';
import { localDate, userWithRole } from '../helpers/catalog-fixtures.js';
import {
  createCustomers,
  createOnSaleShow,
  holdSeatsDirectly,
  holdsApi,
  lapseHold,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let show: OnSaleShow;
let ops: ReturnType<typeof opsApi>;
let customers: { id: string; token: string }[];

const block = (labels: string[], reason = 'HOUSE_SEAT') =>
  ops.post(`/shows/${show.showId}/seats/block`, {
    seatIds: labels.map((l) => show.seat(l)),
    reason,
    note: 'For the director',
  });
const unblock = (labels: string[]) =>
  ops.post(`/shows/${show.showId}/seats/unblock`, { seatIds: labels.map((l) => show.seat(l)) });

async function seatStatus(label: string): Promise<string> {
  const { rows } = await sql.query<{ status: string }>(
    `SELECT status::text AS status FROM show_seats WHERE show_id = $1 AND seat_id = $2`,
    [show.showId, show.seat(label)],
  );
  return rows[0]!.status;
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  ops = opsApi(app, await userWithRole(app, db.url, 'blocker@example.com', 'PLATFORM_ADMIN'));
  customers = await createCustomers(app, db.url, 2);
});

afterAll(async () => {
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('blocking seats', () => {
  it('blocks free seats with a live delta, a reason and an audit record', async () => {
    const before = seatMapSchema.parse((await ops.get(`/shows/${show.showId}/seat-map`)).body);
    const res = await block(['A1', 'A2']).expect(200);
    expect(res.body.changedSeatIds).toEqual([show.seat('A1'), show.seat('A2')].sort());
    expect(res.body.version).toBe(before.version + 1);

    const { rows: outbox } = await sql.query<{ payload: { version: number; changes: unknown } }>(
      `SELECT payload FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'seats.changed'
       ORDER BY id DESC LIMIT 1`,
      [show.showId],
    );
    expect(outbox[0]!.payload.version).toBe(res.body.version);
    expect(outbox[0]!.payload.changes).toEqual(
      [show.seat('A1'), show.seat('A2')].sort().map((id) => [id, 'X']),
    );

    const map = seatMapSchema.parse((await ops.get(`/shows/${show.showId}/seat-map`)).body);
    expect(new Map(map.seats).get(show.seat('A1'))).toBe('X');
    // Customers see the same state on the public map.
    const publicMap = await request(app.getHttpServer())
      .get(`/api/v1/shows/${show.showId}/seat-map`)
      .expect(200);
    expect(new Map(seatMapSchema.parse(publicMap.body).seats).get(show.seat('A2'))).toBe('X');

    const occupancy = showOccupancySchema.parse(
      (await ops.get(`/shows/${show.showId}/occupancy`).expect(200)).body,
    );
    expect(occupancy.counts.blocked).toBe(2);
    expect(occupancy.seats.find((s) => s.label === 'A1')).toMatchObject({
      state: 'X',
      reason: 'HOUSE_SEAT',
      note: 'For the director',
      blockedBy: 'blocker@example.com',
    });
    expect(await auditActions(sql, 'show', show.showId)).toContain('show.seats.block');

    // Blocking again changes nothing and bumps no version.
    const again = await block(['A1']).expect(200);
    expect(again.body).toEqual({ changedSeatIds: [], version: res.body.version });
  });

  it('customers cannot hold a blocked seat', async () => {
    const res = await holdsApi(app, customers[0]!.token).create(show.showId, [show.seat('A1')]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SEAT_UNAVAILABLE');
  });

  it('refuses held and booked seats, all or nothing', async () => {
    const hold = await holdsApi(app, customers[0]!.token)
      .create(show.showId, [show.seat('B1')])
      .expect(201);
    const refused = await block(['B1', 'B2']).expect(409);
    expect(refused.body.code).toBe('SEAT_UNAVAILABLE');
    expect(refused.body.meta.unavailableSeatIds).toEqual([show.seat('B1')]);
    expect(await seatStatus('B2')).toBe('AVAILABLE');
    await holdsApi(app, customers[0]!.token).release(hold.body.holdId).expect(204);

    await bookAndPay(app, show, customers[1]!.token, ['C1']);
    expect((await block(['C1']).expect(409)).body.code).toBe('SEAT_UNAVAILABLE');
    expect(await seatStatus('C1')).toBe('BOOKED');
  });

  it('takes a seat whose hold has lapsed and closes that hold', async () => {
    const holdId = await holdSeatsDirectly(sql, show.showId, [show.seat('B5')]);
    await lapseHold(sql, holdId);
    await block(['B5'], 'BROKEN').expect(200);
    const { rows } = await sql.query(
      `SELECT status::text AS status FROM seat_holds WHERE id = $1`,
      [holdId],
    );
    expect(rows).toEqual([{ status: 'EXPIRED' }]);
  });

  it('unblocks seats back on sale, audited', async () => {
    const res = await unblock(['A1', 'A3']).expect(200);
    expect(res.body.changedSeatIds).toEqual([show.seat('A1')]);
    expect(await seatStatus('A1')).toBe('AVAILABLE');
    const { rowCount } = await sql.query(
      `SELECT 1 FROM show_seat_blocks WHERE show_id = $1 AND seat_id = $2`,
      [show.showId, show.seat('A1')],
    );
    expect(rowCount).toBe(0);
    expect(await auditActions(sql, 'show', show.showId)).toContain('show.seats.unblock');
  });

  it('rejects seats that are not part of the show', async () => {
    const res = await ops
      .post(`/shows/${show.showId}/seats/block`, {
        seatIds: ['00000000-0000-7000-8000-000000000000'],
        reason: 'OTHER',
      })
      .expect(422);
    expect(res.body.code).toBe('SEATS_NOT_IN_SHOW');
  });

  it('creates the inventory when blocking on a show that is not on sale yet', async () => {
    const scheduled = await ops
      .post('/shows/schedule', {
        eventId: show.movieId,
        hallId: show.hallId,
        format: '2D',
        startDate: localDate('Asia/Kolkata', 9),
        endDate: localDate('Asia/Kolkata', 9),
        times: ['10:00'],
      })
      .expect(201);
    const showId = scheduled.body.created[0].showId as string;
    const before = seatMapSchema.parse(
      (await ops.get(`/shows/${showId}/seat-map`).expect(200)).body,
    );
    expect(before.seats.every(([, state]) => state === 'A')).toBe(true);
    await ops
      .post(`/shows/${showId}/seats/block`, { seatIds: [show.seat('D1')], reason: 'BROKEN' })
      .expect(200);
    const after = seatMapSchema.parse(
      (await ops.get(`/shows/${showId}/seat-map`).expect(200)).body,
    );
    expect(after.seats).toHaveLength(64);
    expect(new Map(after.seats).get(show.seat('D1'))).toBe('X');
    expect(after.version).toBe(1);
  });
});

describe('blocking under concurrency', () => {
  it('a block and a customer hold racing for one seat: exactly one wins, every time', async () => {
    const customer = holdsApi(app, customers[0]!.token);
    const seat = show.seat('D8');
    let blocks = 0;
    let holds = 0;
    for (let round = 0; round < 25; round++) {
      const [blocked, held] = await Promise.all([
        ops.post(`/shows/${show.showId}/seats/block`, { seatIds: [seat], reason: 'BROKEN' }),
        customer.create(show.showId, [seat]),
      ]);
      const blockWon = blocked.status === 200 && blocked.body.changedSeatIds.length === 1;
      const holdWon = held.status === 201;
      expect([blockWon, holdWon].filter(Boolean), `round ${round}`).toHaveLength(1);
      expect(blockWon ? held.status : blocked.status).toBe(409);
      if (blockWon) {
        blocks += 1;
        expect(await seatStatus('D8')).toBe('BLOCKED');
        await ops.post(`/shows/${show.showId}/seats/unblock`, { seatIds: [seat] }).expect(200);
      } else {
        holds += 1;
        expect(await seatStatus('D8')).toBe('HELD');
        await customer.release(held.body.holdId).expect(204);
      }
    }
    expect(blocks + holds).toBe(25);
  });
});
