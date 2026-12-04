import { describe, expect, it } from 'vitest';
import { ConfigValidationError, loadConfig } from './load-config.js';

const VALID = { DATABASE_URL: 'postgres://u:p@localhost:5433/db' };
const PEM = '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----';
/** Production also requires real payments, a ticket key and SMTP (Phase 7a). */
const PRODUCTION_EXTRAS = {
  PAYMENT_PROVIDER: 'STRIPE',
  STRIPE_SECRET_KEY: 'sk_test_abc123',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_abc123',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc123',
  TICKET_SIGNING_PRIVATE_KEY: PEM,
  SMTP_URL: 'smtps://user:pass@smtp.example.com:465',
};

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
      payments: {
        provider: 'FAKE',
        stripe: undefined,
        fakeWebhookSecret: 'fake-webhook-secret-for-development',
      },
      tickets: { signingPrivateKeyPem: undefined, verifyPublicKeyPems: [] },
      email: {
        smtpUrl: 'smtp://localhost:1025',
        from: 'Theatre Buddy <tickets@theatrebuddy.local>',
        configured: false,
      },
      demo: false,
      web: { baseUrl: 'http://localhost:5173' },
    });
  });

  it('reads the web app URL used in payment return links and emails', () => {
    expect(loadConfig({ ...VALID, WEB_BASE_URL: 'https://tickets.example/' }).web.baseUrl).toBe(
      'https://tickets.example',
    );
    expect(() => loadConfig({ ...VALID, WEB_BASE_URL: 'tickets.example' })).toThrow(/WEB_BASE_URL/);
  });

  it('requires a signing key in production and accepts one-line PEMs', () => {
    expect(() => loadConfig({ ...VALID, NODE_ENV: 'production' })).toThrow(/AUTH_JWT_PRIVATE_KEY/);
    const config = loadConfig({
      ...VALID,
      ...PRODUCTION_EXTRAS,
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
      ...PRODUCTION_EXTRAS,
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

  describe('payments, tickets and email (Phase 7a)', () => {
    it('requires every Stripe key only when PAYMENT_PROVIDER=STRIPE', () => {
      expect(loadConfig(VALID).payments.stripe).toBeUndefined();
      try {
        loadConfig({ ...VALID, PAYMENT_PROVIDER: 'STRIPE' });
        expect.unreachable();
      } catch (error) {
        const issues = (error as ConfigValidationError).issues.join('\n');
        expect(issues).toMatch(/STRIPE_SECRET_KEY is required/);
        expect(issues).toMatch(/STRIPE_PUBLISHABLE_KEY is required/);
        expect(issues).toMatch(/STRIPE_WEBHOOK_SECRET is required/);
      }
      const config = loadConfig({
        ...VALID,
        PAYMENT_PROVIDER: 'STRIPE',
        STRIPE_SECRET_KEY: 'sk_test_abc123',
        STRIPE_PUBLISHABLE_KEY: 'pk_test_abc123',
        STRIPE_WEBHOOK_SECRET: 'whsec_abc123',
      });
      expect(config.payments).toMatchObject({
        provider: 'STRIPE',
        stripe: {
          secretKey: 'sk_test_abc123',
          publishableKey: 'pk_test_abc123',
          webhookSecret: 'whsec_abc123',
        },
      });
    });

    it('rejects malformed Stripe keys and an unknown provider', () => {
      expect(() => loadConfig({ ...VALID, STRIPE_SECRET_KEY: 'pk_test_wrong_kind' })).toThrow(
        /STRIPE_SECRET_KEY must look like/,
      );
      expect(() => loadConfig({ ...VALID, STRIPE_WEBHOOK_SECRET: 'nope' })).toThrow(
        /STRIPE_WEBHOOK_SECRET/,
      );
      expect(() => loadConfig({ ...VALID, PAYMENT_PROVIDER: 'PAYPAL' })).toThrow(
        /PAYMENT_PROVIDER/,
      );
    });

    it('treats blank Stripe keys as unset', () => {
      expect(loadConfig({ ...VALID, STRIPE_SECRET_KEY: '  ' }).payments.stripe).toBeUndefined();
    });

    it('refuses the FAKE provider and requires a ticket key and SMTP in production', () => {
      try {
        loadConfig({ ...VALID, NODE_ENV: 'production', AUTH_JWT_PRIVATE_KEY: PEM });
        expect.unreachable();
      } catch (error) {
        const issues = (error as ConfigValidationError).issues.join('\n');
        expect(issues).toMatch(/PAYMENT_PROVIDER=FAKE is not allowed/);
        expect(issues).toMatch(/TICKET_SIGNING_PRIVATE_KEY is required/);
        expect(issues).toMatch(/SMTP_URL is required/);
      }
    });

    it('DEMO_MODE allows simulated payments and no SMTP in production, and only then', () => {
      const demo = {
        ...VALID,
        NODE_ENV: 'production',
        AUTH_JWT_PRIVATE_KEY: PEM,
        TICKET_SIGNING_PRIVATE_KEY: PEM,
        PAYMENT_PROVIDER: 'FAKE',
      };
      const config = loadConfig({ ...demo, DEMO_MODE: 'true' });
      expect(config.demo).toBe(true);
      expect(config.payments.provider).toBe('FAKE');
      expect(config.email.configured).toBe(false);
      // Off by default: production keeps refusing both.
      expect(() => loadConfig(demo)).toThrow(/PAYMENT_PROVIDER=FAKE is not allowed/);
      expect(() => loadConfig({ ...demo, DEMO_MODE: 'false' })).toThrow(/SMTP_URL is required/);
      // Demo mode never waives the signing keys.
      expect(() =>
        loadConfig({ ...demo, DEMO_MODE: 'true', TICKET_SIGNING_PRIVATE_KEY: '' }),
      ).toThrow(/TICKET_SIGNING_PRIVATE_KEY is required/);
      expect(() => loadConfig({ ...VALID, DEMO_MODE: 'yes' })).toThrow(/DEMO_MODE/);
    });

    it('parses one-line ticket keys and a comma-separated list of retired public keys', () => {
      const config = loadConfig({
        ...VALID,
        TICKET_SIGNING_PRIVATE_KEY: PEM,
        TICKET_VERIFY_PUBLIC_KEYS:
          '-----BEGIN PUBLIC KEY-----\\nAAA\\n-----END PUBLIC KEY-----, -----BEGIN PUBLIC KEY-----\\nBBB\\n-----END PUBLIC KEY-----',
      });
      expect(config.tickets.signingPrivateKeyPem).toBe(
        '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----',
      );
      expect(config.tickets.verifyPublicKeyPems).toEqual([
        '-----BEGIN PUBLIC KEY-----\nAAA\n-----END PUBLIC KEY-----',
        '-----BEGIN PUBLIC KEY-----\nBBB\n-----END PUBLIC KEY-----',
      ]);
      expect(() => loadConfig({ ...VALID, TICKET_SIGNING_PRIVATE_KEY: 'x' })).toThrow(/PKCS#8/);
      expect(() => loadConfig({ ...VALID, TICKET_VERIFY_PUBLIC_KEYS: 'x' })).toThrow(/SPKI/);
    });

    it('validates SMTP_URL', () => {
      expect(loadConfig({ ...VALID, SMTP_URL: 'smtp://mail:2525' }).email.smtpUrl).toBe(
        'smtp://mail:2525',
      );
      expect(() => loadConfig({ ...VALID, SMTP_URL: 'http://mail' })).toThrow(/SMTP_URL/);
    });
  });
});
