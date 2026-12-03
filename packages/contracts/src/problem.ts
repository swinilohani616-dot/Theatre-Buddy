import { z } from 'zod';
import { ERROR_CODES } from './errors.js';

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/** One invalid field in a VALIDATION_FAILED response. `path` uses dot notation, e.g. `seatIds.2`. */
export const fieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

/**
 * RFC 9457 problem details, extended with a stable `code` and the `requestId`
 * that also appears in server logs, so a user-reported error can be traced.
 */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: z.enum(ERROR_CODES as [string, ...string[]]),
  detail: z.string().optional(),
  requestId: z.string().optional(),
  fields: z.array(fieldErrorSchema).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});
export type Problem = z.infer<typeof problemSchema>;

export const PROBLEM_TYPE_BASE = 'https://theatrebuddy.app/errors/';

/** `SEAT_UNAVAILABLE` → `https://theatrebuddy.app/errors/seat-unavailable` */
export function problemTypeFor(code: string): string {
  return PROBLEM_TYPE_BASE + code.toLowerCase().replaceAll('_', '-');
}
