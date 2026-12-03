import { describe, expect, it } from 'vitest';
import {
  ERROR_CATALOG,
  addMoney,
  errorCodeForStatus,
  formatMoney,
  isErrorCode,
  moneySchema,
  pageQuerySchema,
  problemSchema,
  problemTypeFor,
} from './index.js';

describe('error catalog', () => {
  it('maps every code to its own HTTP status via errorCodeForStatus (round trip)', () => {
    // Generic codes must round-trip so the API error filter stays consistent.
    for (const code of [
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'RATE_LIMITED',
    ] as const) {
      expect(errorCodeForStatus(ERROR_CATALOG[code].status)).toBe(code);
    }
  });

  it('falls back to INTERNAL for unknown 5xx and VALIDATION_FAILED for unknown 4xx', () => {
    expect(errorCodeForStatus(502)).toBe('INTERNAL');
    expect(errorCodeForStatus(418)).toBe('VALIDATION_FAILED');
  });

  it('recognises valid codes only', () => {
    expect(isErrorCode('NOT_FOUND')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});

describe('problem details', () => {
  it('builds kebab-case type URLs', () => {
    expect(problemTypeFor('SEAT_UNAVAILABLE')).toBe(
      'https://theatrebuddy.app/errors/seat-unavailable',
    );
  });

  it('accepts a well-formed problem and rejects unknown codes', () => {
    const ok = problemSchema.safeParse({
      type: problemTypeFor('NOT_FOUND'),
      title: 'Not found',
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'abc',
    });
    expect(ok.success).toBe(true);
    const bad = problemSchema.safeParse({ type: 'x', title: 'x', status: 404, code: 'NOPE' });
    expect(bad.success).toBe(false);
  });
});

describe('money', () => {
  it('rejects fractional and negative amounts and bad currencies', () => {
    expect(moneySchema.safeParse({ amountMinor: 10.5, currency: 'INR' }).success).toBe(false);
    expect(moneySchema.safeParse({ amountMinor: -1, currency: 'INR' }).success).toBe(false);
    expect(moneySchema.safeParse({ amountMinor: 100, currency: 'inr' }).success).toBe(false);
  });

  it('adds same-currency amounts and refuses mixed currencies', () => {
    expect(
      addMoney({ amountMinor: 100, currency: 'INR' }, { amountMinor: 250, currency: 'INR' }),
    ).toEqual({
      amountMinor: 350,
      currency: 'INR',
    });
    expect(() =>
      addMoney({ amountMinor: 1, currency: 'INR' }, { amountMinor: 1, currency: 'USD' }),
    ).toThrow(/Cannot add/);
  });

  it('formats minor units for display', () => {
    expect(formatMoney({ amountMinor: 35000, currency: 'INR' })).toBe('₹350.00');
    expect(formatMoney({ amountMinor: 1200, currency: 'JPY' }, 'en-US')).toBe('¥1,200');
  });
});

describe('pagination', () => {
  it('applies the default page size and caps the maximum', () => {
    expect(pageQuerySchema.parse({}).limit).toBe(20);
    expect(pageQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(pageQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });
});
