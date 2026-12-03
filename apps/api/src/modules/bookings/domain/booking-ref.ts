import { randomBytes } from 'node:crypto';

/**
 * Crockford base32 without the ambiguous I, L, O and U (docs/03 `booking_ref`), so a
 * reference read aloud or typed from a ticket cannot be confused ("0" vs "O", "1" vs "I").
 */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A random code of `length` Crockford characters (5 bits each). The default 8 characters give
 * 2^40 ≈ 1.1 × 10^12 references, so collisions are rare; the caller still retries on the
 * UNIQUE constraint.
 */
export function randomCrockford(length: number, random: (n: number) => Buffer = randomBytes) {
  const bytes = random(length);
  let out = '';
  for (let i = 0; i < length; i++) out += CROCKFORD_ALPHABET[bytes[i]! & 31];
  return out;
}

export const generateBookingRef = (random?: (n: number) => Buffer) => randomCrockford(8, random);

/** Ticket codes are longer (12 characters, 60 bits): they are printed under each QR code. */
export const generateTicketCode = (random?: (n: number) => Buffer) => randomCrockford(12, random);
