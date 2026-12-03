import { idempotencyKeySchema } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';

/** Validates the required `Idempotency-Key` header (docs/04 §1), as the holds endpoint does. */
export function requireIdempotencyKey(rawKey: string | undefined): string {
  if (rawKey === undefined || rawKey === '') {
    throw new DomainError('IDEMPOTENCY_KEY_REQUIRED', {
      detail: 'Send an Idempotency-Key header (a new UUID for each attempt).',
    });
  }
  const key = idempotencyKeySchema.safeParse(rawKey);
  if (!key.success) {
    throw new DomainError('VALIDATION_FAILED', {
      fields: [{ path: 'Idempotency-Key', message: key.error.issues[0]!.message }],
    });
  }
  return key.data;
}
