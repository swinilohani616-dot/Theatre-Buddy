import { Inject, Injectable } from '@nestjs/common';
import type { DependencyCheck, Readiness } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DB_POOL } from '../database/database.module.js';

const CHECK_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

@Injectable()
export class HealthService {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  async checkDatabase(): Promise<DependencyCheck> {
    const started = performance.now();
    try {
      await withTimeout(this.pool.query('SELECT 1'), CHECK_TIMEOUT_MS);
      return { status: 'up', latencyMs: Math.round(performance.now() - started) };
    } catch (error) {
      // The message is generic on purpose: connection errors can contain host names.
      const reason =
        error instanceof Error && error.message.startsWith('timed out')
          ? error.message
          : 'connection failed';
      return { status: 'down', error: reason };
    }
  }

  async readiness(): Promise<Readiness> {
    const database = await this.checkDatabase();
    return { status: database.status === 'up' ? 'ok' : 'unavailable', checks: { database } };
  }
}
