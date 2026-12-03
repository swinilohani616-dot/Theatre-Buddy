import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sweepExpiredHolds } from '../../src/modules/reservations/index.js';
import { PgListener } from '../../src/platform/database/pg-listener.js';
import { LeaderElection } from '../../src/platform/jobs/leader-election.js';
import { WorkerRuntime } from '../../src/worker-runtime.js';
import { bootApp } from '../helpers/app.js';
import {
  createCustomers,
  createOnSaleShow,
  holdsApi,
  lapseHold,
  resetHolds,
  type OnSaleShow,
} from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
let sql: pg.Client;
let pool: pg.Pool;
let show: OnSaleShow;
let customers: { id: string; token: string }[];
const silent = pino({ level: 'silent' });

async function until(check: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  sql = new pg.Client({ connectionString: db.url });
  await sql.connect();
  pool = new pg.Pool({ connectionString: db.url, max: 6 });
  show = await createOnSaleShow(app, db.url);
  customers = await createCustomers(app, db.url, 3);
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await app?.close();
  await db?.drop();
});

beforeEach(async () => {
  await resetHolds(sql, show.showId);
  await sql.query('DELETE FROM outbox_events');
});

describe('hold sweeper', () => {
  it('releases expired holds, bumps the version once per show and emits events', async () => {
    const [a, b] = [customers[0]!, customers[1]!];
    const first = await holdsApi(app, a.token)
      .create(show.showId, [show.seat('A5'), show.seat('A6')])
      .expect(201);
    const second = await holdsApi(app, b.token)
      .create(show.showId, [show.seat('A7')])
      .expect(201);
    const live = await holdsApi(app, customers[2]!.token)
      .create(show.showId, [show.seat('A8')])
      .expect(201);
    await lapseHold(sql, first.body.holdId as string);
    await lapseHold(sql, second.body.holdId as string);
    await sql.query('DELETE FROM outbox_events');
    const before = Number(
      (await sql.query('SELECT availability_version AS v FROM shows WHERE id = $1', [show.showId]))
        .rows[0].v,
    );

    const result = await sweepExpiredHolds(pool);
    expect(result).toMatchObject({ releasedSeats: 3, expiredHolds: 2, showsChanged: 1 });

    const seats = await sql.query<{ label: string; status: string }>(
      `SELECT st.display_label AS label, ss.status::text AS status
       FROM show_seats ss JOIN seats st ON st.id = ss.seat_id
       WHERE ss.show_id = $1 AND st.display_label IN ('A5', 'A6', 'A7', 'A8') ORDER BY 1`,
      [show.showId],
    );
    expect(seats.rows.map((r) => r.status)).toEqual([
      'AVAILABLE',
      'AVAILABLE',
      'AVAILABLE',
      'HELD',
    ]);
    const holds = await sql.query<{ id: string; status: string; release_reason: string | null }>(
      `SELECT id, status::text AS status, release_reason FROM seat_holds WHERE id = ANY($1)`,
      [[first.body.holdId, second.body.holdId, live.body.holdId]],
    );
    const byId = new Map(holds.rows.map((h) => [h.id, h]));
    expect(byId.get(first.body.holdId as string)).toMatchObject({
      status: 'EXPIRED',
      release_reason: 'EXPIRED',
    });
    expect(byId.get(live.body.holdId as string)?.status).toBe('ACTIVE');

    const events = await sql.query<{ event_type: string; payload: Record<string, unknown> }>(
      'SELECT event_type, payload FROM outbox_events ORDER BY id',
    );
    const delta = events.rows.filter((e) => e.event_type === 'seats.changed');
    expect(delta).toHaveLength(1);
    expect(delta[0]!.payload).toMatchObject({ showId: show.showId, version: before + 1 });
    expect((delta[0]!.payload.changes as string[][]).map(([, s]) => s)).toEqual(['A', 'A', 'A']);
    expect(events.rows.filter((e) => e.event_type === 'hold.expired')).toHaveLength(2);

    // Nothing left to do: a second pass changes nothing.
    expect(await sweepExpiredHolds(pool)).toMatchObject({ releasedSeats: 0, expiredHolds: 0 });
  });

  it('runs inside the worker and the relay publishes its events on live_events', async () => {
    const hold = await holdsApi(app, customers[0]!.token)
      .create(show.showId, [show.seat('B10')])
      .expect(201);
    const received: string[] = [];
    const listener = new PgListener({
      url: db.url,
      channel: 'live_events',
      applicationName: 'test-listener',
      onNotification: (payload) => received.push(payload ?? ''),
    });
    await listener.start();
    const worker = new WorkerRuntime({
      pool,
      databaseUrl: db.url,
      logger: silent,
      intervals: { leaderMs: 100, relayPollMs: 100, sweepMs: 100, invariantMs: 100 },
    });
    try {
      await worker.start();
      await lapseHold(sql, hold.body.holdId as string);
      await until(() => received.some((m) => m.includes('"hold.expired"')));
      const types = received.map((m) => (JSON.parse(m) as { type: string }).type);
      expect(types).toContain('seats.changed');
      await until(() => worker.status().jobs.every((job) => job.runs > 0));
      const status = worker.status();
      expect(status.leader).toBe(true);
      expect(status.invariantViolations).toEqual([]);
      const unpublished = await sql.query('SELECT 1 FROM outbox_events WHERE published_at IS NULL');
      expect(unpublished.rowCount).toBe(0);
    } finally {
      await worker.stop();
      await listener.stop();
    }
  });
});

describe('leader election', () => {
  it('lets exactly one instance lead, and another take over when it stops', async () => {
    const key = 4242n;
    const events: string[] = [];
    const make = (name: string) =>
      new LeaderElection({
        url: db.url,
        lockKey: key,
        applicationName: `test-${name}`,
        intervalMs: 100,
        onChange: (leader) => events.push(`${name}:${leader ? 'lead' : 'follow'}`),
      });
    const one = make('one');
    const two = make('two');
    await one.start();
    await two.start();
    await new Promise((r) => setTimeout(r, 400));
    expect([one.isLeader, two.isLeader]).toEqual([true, false]);

    await one.stop(); // the session ends, PostgreSQL releases the lock
    await until(() => two.isLeader);
    expect(one.isLeader).toBe(false);
    await two.stop();
    expect(events).toEqual(['one:lead', 'one:follow', 'two:lead', 'two:follow']);
  });

  it('a second worker stays idle while the first leads', async () => {
    const options = {
      pool,
      databaseUrl: db.url,
      logger: silent,
      intervals: { leaderMs: 100, relayPollMs: 100 },
      lockKey: 777n,
    };
    const first = new WorkerRuntime({ ...options, instanceId: 'w1' });
    const second = new WorkerRuntime({ ...options, instanceId: 'w2' });
    await first.start();
    await second.start();
    await new Promise((r) => setTimeout(r, 300));
    expect(first.isLeader).toBe(true);
    expect(second.isLeader).toBe(false);
    expect(second.status().jobs.every((job) => job.runs === 0)).toBe(true);
    await first.stop();
    await until(() => second.isLeader);
    await second.settled();
    await until(() => second.status().jobs.some((job) => job.runs > 0));
    await second.stop();
  });

  it('steps down when its database session is killed', async () => {
    const election = new LeaderElection({
      url: db.url,
      lockKey: 999n,
      applicationName: 'test-killable',
      intervalMs: 100,
      onChange: () => undefined,
    });
    await election.start();
    expect(election.isLeader).toBe(true);
    await sql.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'test-killable'`,
    );
    await until(() => !election.isLeader);
    // It reconnects and wins again, since nobody else holds the lock.
    await until(() => election.isLeader, 5000);
    await election.stop();
  });
});
