import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../database/migrate.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase({ migrate: false });
  await runMigrations(db.url);
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
  await db?.drop();
});

async function pgErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe('migrations', () => {
  it('creates every table and extension', async () => {
    const tables = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`,
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual([
      'audit_logs',
      'booking_seats',
      'bookings',
      'cities',
      'coupon_redemptions',
      'coupons',
      'events',
      'fake_provider_payments',
      'fake_provider_refunds',
      'hall_layouts',
      'halls',
      'idempotency_keys',
      'layout_elements',
      'layout_rows',
      'layout_sections',
      'notification_log',
      'outbox_events',
      'payment_webhook_events',
      'payments',
      'refresh_sessions',
      'refunds',
      'screens',
      'seat_categories',
      'seat_hold_items',
      'seat_holds',
      'seats',
      'show_cancellations',
      'show_category_prices',
      'show_seat_blocks',
      'show_seats',
      'shows',
      'ticket_scans',
      'tickets',
      'users',
      'venue_staff_roles',
      'venues',
    ]);
    const extensions = await client.query<{ extname: string }>(`SELECT extname FROM pg_extension`);
    expect(extensions.rows.map((r) => r.extname)).toEqual(
      expect.arrayContaining(['citext', 'btree_gist', 'pgcrypto', 'pg_trgm']),
    );
  });

  it('is idempotent: re-running applies nothing new', async () => {
    const count = async () =>
      (
        await client.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
        )
      ).rows[0]?.n;
    const before = await count();
    await runMigrations(db.url);
    expect(await count()).toBe(before);
    expect(before).toBe(12);
  });
});

describe('users table constraints', () => {
  it('generates time-ordered UUIDv7 primary keys', async () => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name) VALUES ('first@example.com', 'First'), ('second@example.com', 'Second')
       RETURNING id`,
    );
    for (const { id } of rows) expect(id[14]).toBe('7'); // version nibble
    expect(rows[0]!.id < rows[1]!.id).toBe(true);
  });

  it('treats emails case-insensitively for uniqueness', async () => {
    await client.query(`INSERT INTO users (email, full_name) VALUES ('Asha@Example.com', 'Asha')`);
    const code = await pgErrorCode(
      client.query(`INSERT INTO users (email, full_name) VALUES ('asha@example.COM', 'Other')`),
    );
    expect(code).toBe('23505'); // unique_violation
  });

  it('rejects phone numbers that are not E.164 and blank names', async () => {
    expect(
      await pgErrorCode(
        client.query(
          `INSERT INTO users (email, full_name, phone) VALUES ('p@x.com', 'P', '98000')`,
        ),
      ),
    ).toBe('23514'); // check_violation
    expect(
      await pgErrorCode(
        client.query(`INSERT INTO users (email, full_name) VALUES ('b@x.com', '   ')`),
      ),
    ).toBe('23514');
    await client.query(
      `INSERT INTO users (email, full_name, phone) VALUES ('ok@x.com', 'Ok', '+919800000000')`,
    );
  });

  it('maintains updated_at on update via trigger', async () => {
    const inserted = await client.query<{ id: string; updated_at: Date }>(
      `INSERT INTO users (email, full_name, updated_at) VALUES ('t@x.com', 'T', now() - interval '1 day')
       RETURNING id, updated_at`,
    );
    const row = inserted.rows[0]!;
    const updated = await client.query<{ updated_at: Date }>(
      `UPDATE users SET full_name = 'T2' WHERE id = $1 RETURNING updated_at`,
      [row.id],
    );
    expect(updated.rows[0]!.updated_at.getTime()).toBeGreaterThan(row.updated_at.getTime());
  });
});

describe('outbox notification trigger', () => {
  it('notifies listeners only when the inserting transaction commits', async () => {
    const listener = new pg.Client({ connectionString: db.url });
    await listener.connect();
    const received: string[] = [];
    listener.on('notification', (msg) => received.push(msg.channel));
    await listener.query('LISTEN outbox');

    const insert = `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
                    VALUES ('show', uuidv7(), 'seats.changed', '{}')`;

    await client.query('BEGIN');
    await client.query(insert);
    await client.query('ROLLBACK');

    await client.query('BEGIN');
    await client.query(insert);
    await client.query(insert);
    await client.query('COMMIT');

    // Round-trip a query on the listener so pending notifications are delivered.
    await listener.query('SELECT 1');
    await listener.end();

    // Rolled-back insert: no notification. Committed transaction: PostgreSQL collapses
    // identical notifications within one transaction into one.
    expect(received).toEqual(['outbox']);
  });
});
