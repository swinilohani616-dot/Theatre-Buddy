import { z } from 'zod';

const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

/**
 * Every environment variable the backend reads, validated once at startup.
 * The process refuses to start with invalid configuration (docs/02 §8).
 */
export const envSchema = z
  .object({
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
    /**
     * Ed25519 private key (PKCS#8 PEM) that signs access tokens. Literal "\n" sequences are
     * accepted so the key fits on one line. Required in production; when absent in
     * development or test, an ephemeral key is generated at startup.
     */
    AUTH_JWT_PRIVATE_KEY: z
      .string()
      .optional()
      .transform((value) => value?.replaceAll('\\n', '\n').trim() || undefined)
      .refine((value) => value === undefined || value.startsWith('-----BEGIN PRIVATE KEY-----'), {
        message: 'AUTH_JWT_PRIVATE_KEY must be a PKCS#8 PEM ("-----BEGIN PRIVATE KEY-----")',
      }),
    AUTH_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    AUTH_REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Set to false only for automated tests that make many auth requests. */
    RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    /** Number of reverse proxies in front of the API, so client IPs are read correctly. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    /** Port of the worker's status endpoint (GET /health); 0 disables it. */
    WORKER_STATUS_PORT: z.coerce.number().int().min(0).max(65_535).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.AUTH_JWT_PRIVATE_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_JWT_PRIVATE_KEY'],
        message: 'AUTH_JWT_PRIVATE_KEY is required in production (run `pnpm auth:keygen`)',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Application configuration in the shape the code uses (grouped, camelCase). */
export interface AppConfig {
  env: Env['NODE_ENV'];
  isProduction: boolean;
  http: { port: number; corsOrigins: string[] };
  log: { level: Env['LOG_LEVEL']; pretty: boolean };
  database: { url: string; poolMax: number };
  auth: {
    /** undefined → generate an ephemeral key (development and test only). */
    jwtPrivateKeyPem: string | undefined;
    accessTokenTtlSeconds: number;
    refreshTokenTtlDays: number;
    /** Secure cookies need HTTPS; local development runs over plain HTTP. */
    cookieSecure: boolean;
  };
  rateLimit: { enabled: boolean };
  trustProxyHops: number;
  worker: { statusPort: number };
}
