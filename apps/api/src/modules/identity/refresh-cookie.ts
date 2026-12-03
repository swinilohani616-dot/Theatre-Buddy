import type { Request, Response } from 'express';
import { DomainError } from '../../platform/http/domain-error.js';

export const REFRESH_COOKIE = 'tb_rt';
/** The cookie is only ever sent to the auth endpoints, never to the rest of the API. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
/**
 * Custom header required on cookie-authenticated endpoints. Browsers cannot attach it to
 * cross-site form posts, so together with SameSite=Strict it blocks CSRF (docs/08 §1).
 */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'theatre-buddy';

/** Reads one cookie from the Cookie header without a parsing library. */
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function setRefreshCookie(
  response: Response,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  response.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
  });
}

export function clearRefreshCookie(response: Response, secure: boolean): void {
  response.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });
}

export function assertCsrfHeader(request: Request): void {
  if (request.headers[CSRF_HEADER] !== CSRF_HEADER_VALUE) {
    throw new DomainError('FORBIDDEN', {
      detail: `Missing ${CSRF_HEADER}: ${CSRF_HEADER_VALUE} header.`,
    });
  }
}
