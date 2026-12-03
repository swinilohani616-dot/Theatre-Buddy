import { holdSchema, myHoldResponseSchema, IDEMPOTENCY_KEY_HEADER } from '@theatre-buddy/contracts';
import { z } from 'zod';
import { apiRequest } from './client';

/** Seat holds ("Reserve seats", docs/04 §7). */

export const holdKeys = {
  mine: (showId: string) => ['my-hold', showId] as const,
};

const enc = encodeURIComponent;

/** POST with the attempt's Idempotency-Key: retries after a lost response reuse the same key. */
export const createHold = (showId: string, seatIds: string[], idempotencyKey: string) =>
  apiRequest(`/api/v1/shows/${enc(showId)}/holds`, holdSchema, {
    method: 'POST',
    body: { seatIds },
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
  });

export const fetchMyHold = (showId: string, { signal }: { signal?: AbortSignal } = {}) =>
  apiRequest(
    `/api/v1/shows/${enc(showId)}/my-hold`,
    myHoldResponseSchema,
    signal ? { signal } : {},
  );

export const extendHold = (holdId: string) =>
  apiRequest(`/api/v1/holds/${enc(holdId)}/extend`, holdSchema, { method: 'POST' });

/** DELETE answers 204 with no body. */
export const releaseHold = (holdId: string) =>
  apiRequest(`/api/v1/holds/${enc(holdId)}`, z.unknown(), { method: 'DELETE' });
