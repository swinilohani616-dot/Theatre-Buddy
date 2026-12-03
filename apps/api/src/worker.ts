import 'reflect-metadata';
import { pino } from 'pino';
import { ConfigValidationError, loadConfig } from './platform/config/load-config.js';
import { createPool } from './platform/database/database.js';
import { REDACT_PATHS } from './platform/logging/logger-options.js';
import { WorkerRuntime } from './worker-runtime.js';

/**
 * Worker process entry point (docs/02 §9): background jobs and the outbox relay. Run any
 * number of instances; one becomes leader through a PostgreSQL advisory lock.
 */
async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = pino({
    level: config.log.level,
    name: 'theatre-buddy-worker',
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...(config.log.pretty && {
      transport: { target: 'pino-pretty', options: { singleLine: true, colorize: true } },
    }),
  });
  const pool = createPool({
    ...config.database,
    poolMax: Math.min(config.database.poolMax, 5),
    applicationName: 'theatre-buddy-worker',
  });
  pool.on('error', (error) => logger.error({ err: error }, 'Idle PostgreSQL client error'));

  const worker = new WorkerRuntime({
    pool,
    databaseUrl: config.database.url,
    logger,
    statusPort: config.worker.statusPort,
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received: stopping the worker`);
    // A second signal, or a stuck job, should not keep the process alive forever.
    setTimeout(() => process.exit(1), 15_000).unref();
    worker
      .stop()
      .then(() => pool.end())
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Worker shutdown failed');
        process.exit(1);
      });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await worker.start();
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof ConfigValidationError ? error.message : error);
  process.exit(1);
});
