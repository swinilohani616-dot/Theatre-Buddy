import {
  Global,
  Inject,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type pg from 'pg';
import type { AppConfig } from '../config/config.schema.js';
import { APP_CONFIG } from '../config/config.module.js';
import { createDatabase, createPool, type Database } from './database.js';

/** Injection tokens. Inject `DB` for queries; `DB_POOL` only for health checks and LISTEN/NOTIFY. */
export const DB = Symbol('DB');
export const DB_POOL = Symbol('DB_POOL');

@Global()
@Module({})
export class DatabaseModule implements OnApplicationShutdown {
  private static readonly logger = new Logger('Database');

  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  static forRoot(applicationName: 'theatre-buddy-api' | 'theatre-buddy-worker'): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DB_POOL,
          inject: [APP_CONFIG],
          useFactory: (config: AppConfig) => {
            const pool = createPool({ ...config.database, applicationName });
            // An idle client can fail (e.g. the server restarts). Without a listener,
            // pg emits an unhandled 'error' event that would crash the process.
            pool.on('error', (error) => {
              DatabaseModule.logger.error({ err: error }, 'Idle PostgreSQL client error');
            });
            return pool;
          },
        },
        {
          provide: DB,
          inject: [DB_POOL],
          useFactory: (pool: pg.Pool): Database => createDatabase(pool),
        },
      ],
      exports: [DB, DB_POOL],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
