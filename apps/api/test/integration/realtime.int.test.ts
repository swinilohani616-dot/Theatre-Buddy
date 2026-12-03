import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import {
  LIVE_CLIENT_EVENTS,
  LIVE_NAMESPACE,
  LIVE_SERVER_EVENTS,
  type SeatStatusChanged,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import { pino } from 'pino';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sweepExpiredHolds } from '../../src/modules/reservations/index.js';
import { WorkerRuntime } from '../../src/worker-runtime.js';
import { bootApp } from '../helpers/app.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  lapseHold,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

/**
 * End to end: REST hold → outbox row → worker relay (in-process) → pg_notify('live_events')
 * → API LISTEN → Socket.IO room → socket.io-client.
 */

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let workerPool: pg.Pool;
let worker: WorkerRuntime;
let show: OnSaleShow;
let baseUrl: string;
let customers: { id: string; token: string }[];
const sockets: Socket[] = [];

function connect(token?: string): Promise<Socket> {
  const socket = io(`${baseUrl}${LIVE_NAMESPACE}`, {
    transports: ['websocket'],
    reconnection: false,
    ...(token && { auth: { token } }),
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return socket.timeout(5000).emitWithAck(event, payload) as Promise<T>;
}

/** Collects events of one type for later assertions. */
function record<T>(socket: Socket, event: string): T[] {
  const seen: T[] = [];
  socket.on(event, (payload: T) => seen.push(payload));
  return seen;
}

async function until(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for realtime events');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const currentVersion = async () =>
  Number(
    (
      await sql.query<{ v: string }>('SELECT availability_version AS v FROM shows WHERE id = $1', [
        show.showId,
      ])
    ).rows[0]!.v,
  );

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  await app.listen(0);
  const address = (app.getHttpServer() as Server).address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  show = await createOnSaleShow(app, db.url);
  customers = await createCustomers(app, db.url, 4);

  workerPool = new pg.Pool({ connectionString: db.url, max: 4 });
  worker = new WorkerRuntime({
    pool: workerPool,
    databaseUrl: db.url,
    logger: pino({ level: 'silent' }),
    // The sweeper and invariant checker are driven explicitly by the tests.
    intervals: { leaderMs: 200, relayPollMs: 200, sweepMs: 3_600_000, invariantMs: 3_600_000 },
  });
  await worker.start();
  expect(worker.isLeader).toBe(true);
});

afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await worker?.stop();
  await workerPool?.end();
  await sql?.end();
  await app?.close();
  await db?.drop();
});

describe('live seat updates', () => {
  it('delivers ordered deltas to every subscriber after a hold and a release', async () => {
    const [watcherA, watcherB] = await Promise.all([connect(), connect()]);
    const known = await currentVersion();
    for (const socket of [watcherA, watcherB]) {
      const ack = await emitAck<{ ok: boolean; currentVersion: number; resync: boolean }>(
        socket,
        LIVE_CLIENT_EVENTS.showSubscribe,
        { showId: show.showId, knownVersion: known },
      );
      expect(ack).toEqual({ ok: true, currentVersion: known, resync: false });
    }
    const seenA = record<SeatStatusChanged>(watcherA, LIVE_SERVER_EVENTS.seatStatusChanged);
    const seenB = record<SeatStatusChanged>(watcherB, LIVE_SERVER_EVENTS.seatStatusChanged);

    const api = holdsApi(app, customers[0]!.token);
    const started = Date.now();
    const hold = await api.create(show.showId, [show.seat('B7'), show.seat('B8')]).expect(201);
    await until(() => seenA.length >= 1 && seenB.length >= 1);
    const latencyMs = Date.now() - started;
    await api.release(hold.body.holdId as string).expect(204);
    await until(() => seenA.length >= 2 && seenB.length >= 2);

    const seats = [show.seat('B7'), show.seat('B8')].sort();
    const expected = [
      { showId: show.showId, version: known + 1, changes: seats.map((id) => [id, 'H']) },
      { showId: show.showId, version: known + 2, changes: seats.map((id) => [id, 'A']) },
    ];
    expect(seenA).toEqual(expected);
    expect(seenB).toEqual(expected);
    // Commit → relay → NOTIFY → LISTEN → socket, well within the 1 s target.
    expect(latencyMs).toBeLessThan(1000);
    console.warn(`[realtime] hold → delta latency: ${latencyMs} ms`);
  });

  it('tells a client with a stale version to resync, and rejects unknown shows', async () => {
    const socket = await connect();
    const current = await currentVersion();
    const stale = await emitAck<{ ok: boolean; currentVersion: number; resync: boolean }>(
      socket,
      LIVE_CLIENT_EVENTS.showSubscribe,
      { showId: show.showId, knownVersion: Math.max(0, current - 1) },
    );
    expect(stale).toEqual({ ok: true, currentVersion: current, resync: current > 0 });
    const unknown = await emitAck<{ ok: boolean; error: string }>(
      socket,
      LIVE_CLIENT_EVENTS.showSubscribe,
      { showId: '01900000-0000-7000-8000-000000000099' },
    );
    expect(unknown).toEqual({ ok: false, error: 'NOT_FOUND' });
    const invalid = await emitAck<{ ok: boolean }>(socket, LIVE_CLIENT_EVENTS.showSubscribe, {
      showId: 'nope',
    });
    expect(invalid.ok).toBe(false);
  });

  it('turns an oversized delta into show:resync_required', async () => {
    const socket = await connect();
    await emitAck(socket, LIVE_CLIENT_EVENTS.showSubscribe, { showId: show.showId });
    const resyncs = record<{ showId: string; version: number }>(
      socket,
      LIVE_SERVER_EVENTS.showResyncRequired,
    );
    const huge = Array.from({ length: 400 }, (_, i) => [
      `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`,
      'H',
    ]);
    await sql.query(
      `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
       VALUES ('show', $1, 'seats.changed', $2::jsonb)`,
      [show.showId, JSON.stringify({ showId: show.showId, version: 999, changes: huge })],
    );
    await until(() => resyncs.length >= 1);
    expect(resyncs[0]).toEqual({ showId: show.showId, version: 999 });
  });

  it('answers ping with the server time', async () => {
    const socket = await connect();
    const pong = await emitAck<{ t: number; serverTime: string }>(socket, LIVE_CLIENT_EVENTS.ping, {
      t: 42,
    });
    expect(pong.t).toBe(42);
    expect(Math.abs(Date.parse(pong.serverTime) - Date.now())).toBeLessThan(5000);
  });
});

describe('private hold rooms', () => {
  it('only the owner can join, and receives hold:expired when the sweeper releases it', async () => {
    const [owner, other] = [customers[1]!, customers[2]!];
    const hold = await holdsApi(app, owner.token)
      .create(show.showId, [show.seat('C10')])
      .expect(201);
    const holdId = hold.body.holdId as string;

    const anonymous = await connect();
    expect(await emitAck(anonymous, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId })).toEqual({
      ok: false,
      error: 'UNAUTHENTICATED',
    });
    const stranger = await connect(other.token);
    expect(await emitAck(stranger, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId })).toEqual({
      ok: false,
      error: 'NOT_FOUND',
    });
    // A fresh token in the payload also works (sockets outlive 15-minute access tokens).
    const ownerSocket = await connect();
    expect(
      await emitAck(ownerSocket, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId, token: owner.token }),
    ).toEqual({ ok: true });

    const expiredOwner = record<{ holdId: string; releasedSeatIds: string[] }>(
      ownerSocket,
      LIVE_SERVER_EVENTS.holdExpired,
    );
    const expiredStranger = record(stranger, LIVE_SERVER_EVENTS.holdExpired);
    await lapseHold(sql, holdId);
    await sweepExpiredHolds(workerPool);
    await until(() => expiredOwner.length >= 1);
    expect(expiredOwner[0]).toEqual({ holdId, releasedSeatIds: [show.seat('C10')] });
    expect(expiredStranger).toEqual([]);
  });

  it('sends hold:expiring once, about a minute before expiry', async () => {
    const owner = customers[0]!;
    const hold = await holdsApi(app, owner.token)
      .create(show.showId, [show.seat('D3')])
      .expect(201);
    const holdId = hold.body.holdId as string;
    const socket = await connect(owner.token);
    await emitAck(socket, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId });
    const notices = record<{ holdId: string; secondsLeft: number }>(
      socket,
      LIVE_SERVER_EVENTS.holdExpiring,
    );
    await sql.query(
      `UPDATE seat_holds SET expires_at = now() + interval '50 seconds' WHERE id = $1`,
      [holdId],
    );
    await sql.query(
      `UPDATE show_seats SET held_until = now() + interval '50 seconds' WHERE hold_id = $1`,
      [holdId],
    );
    await sweepExpiredHolds(workerPool);
    await sweepExpiredHolds(workerPool); // a second pass sends nothing new
    await until(() => notices.length >= 1);
    await new Promise((r) => setTimeout(r, 400));
    expect(notices).toHaveLength(1);
    expect(notices[0]!.holdId).toBe(holdId);
    expect(notices[0]!.secondsLeft).toBeGreaterThan(40);
    expect(notices[0]!.secondsLeft).toBeLessThanOrEqual(50);
    await holdsApi(app, owner.token).release(holdId).expect(204);
  });
});

describe('suspended accounts (Phase 8C)', () => {
  it('cannot join their hold room with a token issued before the suspension', async () => {
    const owner = customers[3]!;
    const hold = await holdsApi(app, owner.token)
      .create(show.showId, [show.seat('D10')])
      .expect(201);
    const holdId = hold.body.holdId as string;
    await sql.query(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1`, [owner.id]);
    try {
      const socket = await connect(owner.token);
      expect(await emitAck(socket, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId })).toEqual({
        ok: false,
        error: 'UNAUTHENTICATED',
      });
      expect(
        await emitAck(socket, LIVE_CLIENT_EVENTS.holdSubscribe, { holdId, token: owner.token }),
      ).toEqual({ ok: false, error: 'UNAUTHENTICATED' });
    } finally {
      await sql.query(`UPDATE users SET status = 'ACTIVE' WHERE id = $1`, [owner.id]);
    }
  });
});
