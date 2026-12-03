import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from '../../database/migrate.js';
import type { AppConfig } from '../../src/platform/config/config.schema.js';
import { loadConfig } from '../../src/platform/config/load-config.js';

/** Server used for tests: the docker-compose PostgreSQL unless DATABASE_URL says otherwise. */
export const SERVER_URL =
  process.env.DATABASE_URL ?? 'postgres://theatre:theatre@localhost:5433/theatre_buddy';

export interface TestDatabase {
  url: string;
  name: string;
  drop: () => Promise<void>;
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/**
 * Creates an isolated, fully migrated database for one test file, so tests never
 * touch development data and files can run in parallel.
 */
export async function createTestDatabase(
  options: { migrate?: boolean } = {},
): Promise<TestDatabase> {
  const name = `tb_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: SERVER_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = withDatabase(SERVER_URL, name);
  if (options.migrate ?? true) await runMigrations(url);

  return {
    url,
    name,
    drop: async () => {
      // Every integration test file ends with the reservation invariant check (docs/07 §10).
      const violations = await reservationInvariantViolations(url);
      const client = new pg.Client({ connectionString: SERVER_URL });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
      if (violations.length > 0) {
        throw new Error(
          `Reservation invariants violated at the end of the test file:\n${violations.join('\n')}`,
        );
      }
    },
  };
}

/** Runs `reservation_invariant_violations()` (migration 0008) if the database has it. */
export async function reservationInvariantViolations(url: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const exists = await client.query<{ fn: string | null }>(
      `SELECT to_regproc('reservation_invariant_violations')::text AS fn`,
    );
    if (!exists.rows[0]?.fn) return [];
    const { rows } = await client.query<{ check_name: string; detail: string }>(
      'SELECT check_name, detail FROM reservation_invariant_violations()',
    );
    return rows.map((r) => `${r.check_name}: ${r.detail}`);
  } finally {
    await client.end();
  }
}

export function testConfig(databaseUrl: string, overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    // Most tests make many auth requests from one IP; rate limiting has its own test.
    RATE_LIMIT_ENABLED: 'false',
    ...overrides,
  });
}
