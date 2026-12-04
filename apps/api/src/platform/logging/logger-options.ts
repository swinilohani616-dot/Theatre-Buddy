import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Options } from 'pino-http';
import type { AppConfig } from '../config/config.schema.js';

export const REQUEST_ID_HEADER = 'x-request-id';

/** Accept a caller-supplied request ID only if it is short and harmless to log. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Values that must never appear in logs (docs/08 §3: PII redaction). */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  // Platform credentials forwarded by Vercel's edge (never useful in logs).
  'req.headers["x-vercel-oidc-token"]',
  'req.headers["x-vercel-proxy-signature"]',
  'req.headers.forwarded',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.otp',
  '*.email',
  '*.phone',
];

export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
  const header = req.headers[REQUEST_ID_HEADER];
  const id = typeof header === 'string' && SAFE_REQUEST_ID.test(header) ? header : randomUUID();
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

export function pinoHttpOptions(config: AppConfig): Options {
  return {
    level: config.log.level,
    ...(config.log.pretty && {
      transport: { target: 'pino-pretty', options: { singleLine: true, colorize: true } },
    }),
    genReqId: resolveRequestId,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    // Health probes run every few seconds; logging them would drown real traffic.
    autoLogging: { ignore: (req) => req.url?.startsWith('/health') ?? false },
  };
}
