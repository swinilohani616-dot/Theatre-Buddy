import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../src/platform/config/load-config.js';
import { runMigrations } from './migrate.js';
import { runSeed } from './seed.js';
import { DEFAULT_DEMO_PASSWORD, DEMO_PASSWORD_ENV } from './seeds/accounts.js';

/**
 * `pnpm db:reset --yes`: wipes the database named in DATABASE_URL (every table, view, function,
 * type and the migration journal), then migrates and seeds it from scratch. Use it to drop old
 * demo data, since the seed itself only ever adds. DESTRUCTIVE: refuses without `--yes` and
 * whenever NODE_ENV is production.
 */

export interface ResetGuardInput {
  argv: string[];
  nodeEnv: string | undefined;
}

/** Why the reset must not run, or null when it may. */
export function resetRefusal({ argv, nodeEnv }: ResetGuardInput): string | null {
  if (nodeEnv === 'production') return 'Refusing to reset: NODE_ENV is production.';
  if (!argv.includes('--yes')) {
    return 'This deletes ALL data in the database named in DATABASE_URL. Re-run with --yes to confirm.';
  }
  return null;
}

/** "postgres://u:p@host:5433/theatre_buddy" → "theatre_buddy on host:5433" (no credentials). */
export function describeDatabase(url: string): string {
  const parsed = new URL(url);
  return `${decodeURIComponent(parsed.pathname.slice(1))} on ${parsed.host}`;
}

/** Drops everything the migrations created: the public schema and Drizzle's journal. */
export async function wipeDatabase(databaseUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

export async function resetDatabase(databaseUrl: string, password: string) {
  await wipeDatabase(databaseUrl);
  await runMigrations(databaseUrl);
  return runSeed(databaseUrl, password);
}

// CLI entry point: `pnpm db:reset --yes`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const refusal = resetRefusal({ argv: process.argv.slice(2), nodeEnv: process.env.NODE_ENV });
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const password = process.env[DEMO_PASSWORD_ENV] ?? DEFAULT_DEMO_PASSWORD;
  console.log(`Resetting ${describeDatabase(config.database.url)}…`);
  resetDatabase(config.database.url, password)
    .then((summary) => console.log('Database reset, migrated and seeded:', summary))
    .catch((error: unknown) => {
      console.error('Reset failed:', error);
      process.exitCode = 1;
    });
}
