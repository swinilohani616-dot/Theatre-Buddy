import { describe, expect, it } from 'vitest';
import { ConfigValidationError, loadConfig } from './load-config.js';

const VALID = { DATABASE_URL: 'postgres://u:p@localhost:5433/db' };

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    const config = loadConfig(VALID);
    expect(config).toEqual({
      env: 'development',
      isProduction: false,
      http: { port: 3000, corsOrigins: [] },
      log: { level: 'info', pretty: true },
      database: { url: VALID.DATABASE_URL, poolMax: 10 },
      auth: {
        jwtPrivateKeyPem: undefined,
        accessTokenTtlSeconds: 900,
        refreshTokenTtlDays: 30,
        cookieSecure: false,
      },
      rateLimit: { enabled: true },
      trustProxyHops: 0,
      worker: { statusPort: 0 },
    });
  });

  it('requires a signing key in production and accepts one-line PEMs', () => {
    expect(() => loadConfig({ ...VALID, NODE_ENV: 'production' })).toThrow(/AUTH_JWT_PRIVATE_KEY/);
    const config = loadConfig({
      ...VALID,
      NODE_ENV: 'production',
      AUTH_JWT_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
    });
    expect(config.auth.jwtPrivateKeyPem).toBe(
      '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----',
    );
    expect(config.auth.cookieSecure).toBe(true);
    expect(() => loadConfig({ ...VALID, AUTH_JWT_PRIVATE_KEY: 'not a pem' })).toThrow(/PKCS#8/);
  });

  it('coerces numbers and splits CORS origins', () => {
    const config = loadConfig({
      ...VALID,
      NODE_ENV: 'production',
      AUTH_JWT_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
      API_PORT: '8080',
      DATABASE_POOL_MAX: '25',
      CORS_ORIGINS: 'https://a.example, https://b.example',
    });
    expect(config.http).toEqual({
      port: 8080,
      corsOrigins: ['https://a.example', 'https://b.example'],
    });
    expect(config.database.poolMax).toBe(25);
    expect(config.isProduction).toBe(true);
    expect(config.log.pretty).toBe(false);
  });

  it('fails fast when DATABASE_URL is missing', () => {
    expect(() => loadConfig({})).toThrow(ConfigValidationError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('reports every invalid variable at once', () => {
    try {
      loadConfig({ DATABASE_URL: 'mysql://x', API_PORT: '99999', LOG_LEVEL: 'loud' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      const issues = (error as ConfigValidationError).issues.join('\n');
      expect(issues).toMatch(/DATABASE_URL/);
      expect(issues).toMatch(/API_PORT/);
      expect(issues).toMatch(/LOG_LEVEL/);
    }
  });

  it('rejects malformed CORS origins', () => {
    expect(() => loadConfig({ ...VALID, CORS_ORIGINS: 'not a url' })).toThrow(/CORS_ORIGINS/);
  });
});
