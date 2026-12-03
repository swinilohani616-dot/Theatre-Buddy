import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import type { AppConfig } from '../config/config.schema.js';
import { ProblemDetailsFilter } from './problem-details.filter.js';

export const API_PREFIX = 'api/v1';

/**
 * HTTP-level setup shared by `main.ts` and the end-to-end tests, so tests exercise
 * exactly the production pipeline (prefix, headers, CORS, error format, logging).
 */
export function configureHttpApp(app: INestApplication, config: AppConfig): void {
  app.useLogger(app.get(Logger));
  if (config.trustProxyHops > 0) {
    // Behind a load balancer: read the client IP from X-Forwarded-For (rate limits, audit logs).
    (app.getHttpAdapter().getInstance() as { set(k: string, v: number): void }).set(
      'trust proxy',
      config.trustProxyHops,
    );
  }
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health/live', 'health/ready'] });
  app.use(helmet());
  if (config.http.corsOrigins.length > 0) {
    app.enableCors({
      origin: config.http.corsOrigins,
      credentials: true,
      exposedHeaders: ['x-request-id'],
    });
  }
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
