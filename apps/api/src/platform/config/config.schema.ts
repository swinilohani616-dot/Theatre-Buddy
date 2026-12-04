import { z } from 'zod';

const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

/** Optional secret: blank means unset; literal "\\n" sequences become newlines (one-line PEMs). */
const optionalSecret = z
  .string()
  .optional()
  .transform((value) => value?.replaceAll('\\n', '\n').trim() || undefined);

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
    /**
     * A public demo deployment (e.g. the hosted showcase on Vercel). Allows simulated
     * payments and running without SMTP in production, so anyone can try a full booking for
     * free. Never set this on a deployment that takes real money.
     */
    DEMO_MODE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** Port of the worker's status endpoint (GET /health); 0 disables it. */
    WORKER_STATUS_PORT: z.coerce.number().int().min(0).max(65_535).default(0),

    // --- Payments (docs/07 §7, ADR-015) ---
    /** FAKE is for development and automated tests; it is refused in production. */
    PAYMENT_PROVIDER: z.enum(['FAKE', 'STRIPE']).default('FAKE'),
    STRIPE_SECRET_KEY: optionalSecret.pipe(
      z
        .string()
        .regex(/^(sk|rk)_(test|live)_\w+$/, 'STRIPE_SECRET_KEY must look like sk_test_…')
        .optional(),
    ),
    STRIPE_PUBLISHABLE_KEY: optionalSecret.pipe(
      z
        .string()
        .regex(/^pk_(test|live)_\w+$/, 'STRIPE_PUBLISHABLE_KEY must look like pk_test_…')
        .optional(),
    ),
    STRIPE_WEBHOOK_SECRET: optionalSecret.pipe(
      z
        .string()
        .regex(/^whsec_\w+$/, 'STRIPE_WEBHOOK_SECRET must look like whsec_…')
        .optional(),
    ),
    /** HMAC secret for the FAKE provider's signed webhook events. */
    PAYMENT_FAKE_WEBHOOK_SECRET: z.string().min(16).default('fake-webhook-secret-for-development'),

    // --- Tickets (docs/08 §5) ---
    /** Ed25519 PKCS#8 PEM that signs ticket QR tokens. Required in production. */
    TICKET_SIGNING_PRIVATE_KEY: optionalSecret.refine(
      (value) => value === undefined || value.startsWith('-----BEGIN PRIVATE KEY-----'),
      {
        message: 'TICKET_SIGNING_PRIVATE_KEY must be a PKCS#8 PEM ("-----BEGIN PRIVATE KEY-----")',
      },
    ),
    /**
     * Comma-separated SPKI PEM public keys of retired ticket keys that must still verify
     * (key rotation). The current key's public key is always accepted.
     */
    TICKET_VERIFY_PUBLIC_KEYS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .replaceAll('\\n', '\n')
          .split(',')
          .map((pem) => pem.trim())
          .filter(Boolean),
      )
      .pipe(
        z.array(
          z.string().startsWith('-----BEGIN PUBLIC KEY-----', {
            error: 'TICKET_VERIFY_PUBLIC_KEYS must be comma-separated SPKI PEM public keys',
          }),
        ),
      ),

    // --- Email (docs/02, Mailpit in development) ---
    SMTP_URL: z
      .string()
      .regex(/^smtps?:\/\//, 'SMTP_URL must be an smtp:// or smtps:// URL')
      .optional(),
    EMAIL_FROM: z.string().min(3).default('Theatre Buddy <tickets@theatrebuddy.local>'),

    // --- Web app (Phase 7b) ---
    /** Public URL of the web app: payment return links and links in emails point here. */
    WEB_BASE_URL: z
      .url({ protocol: /^https?$/, error: 'WEB_BASE_URL must be an http(s) URL' })
      .default('http://localhost:5173')
      .transform((value) => value.replace(/\/+$/, '')),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.AUTH_JWT_PRIVATE_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_JWT_PRIVATE_KEY'],
        message: 'AUTH_JWT_PRIVATE_KEY is required in production (run `pnpm auth:keygen`)',
      });
    }
    if (env.PAYMENT_PROVIDER === 'STRIPE') {
      for (const key of [
        'STRIPE_SECRET_KEY',
        'STRIPE_PUBLISHABLE_KEY',
        'STRIPE_WEBHOOK_SECRET',
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when PAYMENT_PROVIDER=STRIPE`,
          });
        }
      }
    }
    if (env.NODE_ENV === 'production') {
      if (env.PAYMENT_PROVIDER === 'FAKE' && !env.DEMO_MODE) {
        ctx.addIssue({
          code: 'custom',
          path: ['PAYMENT_PROVIDER'],
          message: 'PAYMENT_PROVIDER=FAKE is not allowed in production (it issues free tickets)',
        });
      }
      if (!env.TICKET_SIGNING_PRIVATE_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['TICKET_SIGNING_PRIVATE_KEY'],
          message: 'TICKET_SIGNING_PRIVATE_KEY is required in production (run `pnpm auth:keygen`)',
        });
      }
      if (!env.SMTP_URL && !env.DEMO_MODE) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_URL'],
          message: 'SMTP_URL is required in production',
        });
      }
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
  payments: {
    provider: Env['PAYMENT_PROVIDER'];
    /** Present only when provider = STRIPE (validated). */
    stripe: { secretKey: string; publishableKey: string; webhookSecret: string } | undefined;
    fakeWebhookSecret: string;
  };
  tickets: {
    /** undefined → ephemeral key (development and test only). */
    signingPrivateKeyPem: string | undefined;
    /** Retired keys that still verify. */
    verifyPublicKeyPems: string[];
  };
  /** `configured`: SMTP_URL was set (otherwise smtpUrl is the local Mailpit default). */
  email: { smtpUrl: string; from: string; configured: boolean };
  /** Public demo deployment (DEMO_MODE): simulated payments, email only if SMTP is set. */
  demo: boolean;
  /** The web app's public URL, without a trailing slash. */
  web: { baseUrl: string };
}
