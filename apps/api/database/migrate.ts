import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { loadConfig } from '../src/platform/config/load-config.js';

/**
 * Locates the SQL migrations whether this file runs from source (`database/migrate.ts`,
 * in tests) or compiled (`dist/database/migrate.js`).
 */
export function resolveMigrationsDir(): string {
  const candidates = [
    new URL('./migrations', import.meta.url),
    new URL('../../database/migrations', import.meta.url),
  ].map((url) => fileURLToPath(url));
  const found = candidates.find((dir) => existsSync(dir));
  if (!found) throw new Error(`Migrations folder not found. Looked in: ${candidates.join(', ')}`);
  return found;
}

/**
 * Applies all pending migrations in order, each in a transaction, and records them in
 * `drizzle.__drizzle_migrations`. Running it again is a no-op.
 */
export async function runMigrations(databaseUrl: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: resolveMigrationsDir() });
  } finally {
    await pool.end();
  }
}

// CLI entry point: `pnpm db:migrate`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig(process.env);
  runMigrations(config.database.url)
    .then(() => console.log('Migrations applied.'))
    .catch((error: unknown) => {
      console.error('Migration failed:', error);
      process.exitCode = 1;
    });
}
