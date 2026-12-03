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
      const client = new pg.Client({ connectionString: SERVER_URL });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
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
