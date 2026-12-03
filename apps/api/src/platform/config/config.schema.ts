import { z } from 'zod';

const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

/**
 * Every environment variable the backend reads, validated once at startup.
 * The process refuses to start with invalid configuration (docs/02 §8).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  DATABASE_URL: z
    .string({ error: 'DATABASE_URL is required' })
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgres:// connection string'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url({ error: 'CORS_ORIGINS must be a comma-separated list of URLs' }))),
});

export type Env = z.infer<typeof envSchema>;

/** Application configuration in the shape the code uses (grouped, camelCase). */
export interface AppConfig {
  env: Env['NODE_ENV'];
  isProduction: boolean;
  http: { port: number; corsOrigins: string[] };
  log: { level: Env['LOG_LEVEL']; pretty: boolean };
  database: { url: string; poolMax: number };
}
