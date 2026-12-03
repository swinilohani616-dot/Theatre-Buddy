import { envSchema, type AppConfig } from './config.schema.js';

export class ConfigValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigValidationError';
  }
}

/**
 * Parses raw environment variables into a typed AppConfig.
 * Pure function (no global access) so it can be unit tested with any input.
 */
export function loadConfig(rawEnv: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    throw new ConfigValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  const env = result.data;
  return {
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    http: { port: env.API_PORT, corsOrigins: env.CORS_ORIGINS },
    log: { level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' },
    database: { url: env.DATABASE_URL, poolMax: env.DATABASE_POOL_MAX },
    auth: {
      jwtPrivateKeyPem: env.AUTH_JWT_PRIVATE_KEY,
      accessTokenTtlSeconds: env.AUTH_ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlDays: env.AUTH_REFRESH_TOKEN_TTL_DAYS,
      cookieSecure: env.NODE_ENV === 'production',
    },
    rateLimit: { enabled: env.RATE_LIMIT_ENABLED },
    trustProxyHops: env.TRUST_PROXY_HOPS,
    worker: { statusPort: env.WORKER_STATUS_PORT },
  };
}
