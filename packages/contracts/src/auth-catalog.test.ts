import { describe, expect, it } from 'vitest';
import {
  createShowSchema,
  eventListQuerySchema,
  localDateSchema,
  passwordProblem,
  registerSchema,
  setShowPricesSchema,
  slugify,
  timeZoneSchema,
  updateProfileSchema,
  venueListQuerySchema,
} from './index.js';

describe('password policy', () => {
  it('accepts a reasonable password', () => {
    expect(passwordProblem('velvet-curtain-42', 'asha@example.com')).toBeNull();
  });

  it.each([
    ['short1', /at least 10/],
    ['x'.repeat(129), /at most 128/],
    ['password123', /too common/],
    ['aaaaaaaaaaaa', /too common/],
    ['ashamehta-2026', /email/],
  ])('rejects %s', (password, message) => {
    expect(passwordProblem(password, 'ashamehta@example.com')).toMatch(message);
  });
});

describe('registerSchema', () => {
  it('normalises input and reports the password problem on the password field', () => {
    const ok = registerSchema.parse({
      email: '  asha@example.com ',
      password: 'velvet-curtain-42',
      fullName: ' Asha Rao ',
    });
    expect(ok).toEqual({
      email: 'asha@example.com',
      password: 'velvet-curtain-42',
      fullName: 'Asha Rao',
    });

    const bad = registerSchema.safeParse({ email: 'a@b.co', password: 'short', fullName: 'A' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path).toEqual(['password']);
  });

  it('rejects invalid emails and phone numbers', () => {
    const result = registerSchema.safeParse({
      email: 'not-an-email',
      password: 'velvet-curtain-42',
      fullName: 'A',
      phone: '98000',
    });
    const paths = result.error?.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['email', 'phone']));
  });
});

describe('updateProfileSchema', () => {
  it('allows removing the phone number with null but rejects empty updates', () => {
    expect(updateProfileSchema.parse({ phone: null })).toEqual({ phone: null });
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
  });
});

describe('catalog field schemas', () => {
  it('validates real calendar dates only', () => {
    expect(localDateSchema.safeParse('2026-12-20').success).toBe(true);
    expect(localDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(localDateSchema.safeParse('20-12-2026').success).toBe(false);
  });

  it('validates IANA time zones', () => {
    expect(timeZoneSchema.safeParse('Asia/Kolkata').success).toBe(true);
    expect(timeZoneSchema.safeParse('Mars/Olympus').success).toBe(false);
  });

  it('slugifies names, dropping accents and punctuation', () => {
    expect(slugify('Galaxy Central, Pune!')).toBe('galaxy-central-pune');
    expect(slugify('  Ciné Élysée  ')).toBe('cine-elysee');
  });
});

describe('list query parsing', () => {
  it('splits comma-separated amenities and rejects unknown ones', () => {
    expect(venueListQuerySchema.parse({ amenities: 'RECLINERS, IMAX' }).amenities).toEqual([
      'RECLINERS',
      'IMAX',
    ]);
    expect(venueListQuerySchema.safeParse({ amenities: 'HOT_TUB' }).success).toBe(false);
  });

  it('applies the default page size and validates ids', () => {
    expect(eventListQuerySchema.parse({}).limit).toBe(20);
    expect(eventListQuerySchema.safeParse({ cityId: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('show admin schemas', () => {
  it('requires an offset in show start times so they are unambiguous', () => {
    const base = { eventId: crypto.randomUUID(), hallId: crypto.randomUUID(), format: '2D' };
    expect(createShowSchema.safeParse({ ...base, startsAt: '2026-12-20T14:30:00Z' }).success).toBe(
      true,
    );
    expect(createShowSchema.safeParse({ ...base, startsAt: '2026-12-20T14:30:00' }).success).toBe(
      false,
    );
  });

  it('rejects duplicate categories in a price list', () => {
    const id = crypto.randomUUID();
    const result = setShowPricesSchema.safeParse({
      prices: [
        { categoryId: id, amountMinor: 100 },
        { categoryId: id, amountMinor: 200 },
      ],
    });
    expect(result.success).toBe(false);
  });
});
