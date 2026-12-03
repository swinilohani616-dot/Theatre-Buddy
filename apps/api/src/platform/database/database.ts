import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../../../database/schema/index.js';

export type Database = NodePgDatabase<typeof schema>;

export interface PoolOptions {
  url: string;
  poolMax: number;
  applicationName: string;
}

export function createPool(options: PoolOptions): pg.Pool {
  return new pg.Pool({
    connectionString: options.url,
    max: options.poolMax,
    // Shows up in pg_stat_activity, which makes it easy to tell api and worker connections apart.
    application_name: options.applicationName,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
}

/** Drizzle client. `casing: 'snake_case'` maps camelCase properties to snake_case columns. */
export function createDatabase(pool: pg.Pool): Database {
  return drizzle({ client: pool, schema, casing: 'snake_case' });
}

/** A Drizzle transaction handle. Repositories accept `DbOrTx` so callers control atomicity. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbOrTx = Database | Transaction;
