import { bookingRefSchema } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { CROCKFORD_ALPHABET, generateBookingRef, generateTicketCode } from './booking-ref.js';

describe('booking references', () => {
  it('uses Crockford base32 without I, L, O or U and matches the contract', () => {
    expect(CROCKFORD_ALPHABET).toHaveLength(32);
    expect(CROCKFORD_ALPHABET).not.toMatch(/[ILOU]/);
    for (let i = 0; i < 500; i++) {
      const ref = generateBookingRef();
      expect(ref).toHaveLength(8);
      expect(bookingRefSchema.safeParse(ref).success).toBe(true);
    }
    expect(generateTicketCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
  });

  it('maps random bytes onto the alphabet (5 bits each)', () => {
    const bytes = Buffer.from([0, 31, 32, 255, 10, 18, 26, 27]);
    expect(generateBookingRef(() => bytes)).toBe('0Z0ZAJTV');
  });

  it('rarely repeats', () => {
    const refs = new Set(Array.from({ length: 10_000 }, () => generateBookingRef()));
    expect(refs.size).toBe(10_000);
  });
});
