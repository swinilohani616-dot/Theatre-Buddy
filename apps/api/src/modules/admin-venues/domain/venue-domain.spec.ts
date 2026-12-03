import { layoutSpecSchema } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../platform/http/domain-error.js';
import { validateSpec } from './validate-spec.js';
import { decodeVenueCursor, encodeVenueCursor } from './venue-cursor.js';
import {
  canManage,
  rolesAt,
  scopedVenueIds,
  scopeIncludes,
  type VenueScope,
} from './venue-scope.js';

const V1 = '019a0000-0000-7000-8000-000000000001';
const V2 = '019a0000-0000-7000-8000-000000000002';

describe('venue scope', () => {
  const staff: VenueScope = {
    all: false,
    roles: new Map([
      [V1, ['VENUE_MANAGER']],
      [V2, ['BOX_OFFICE', 'SCANNER']],
    ]),
  };

  it('lets platform admins see and manage everything', () => {
    const admin: VenueScope = { all: true };
    expect(scopeIncludes(admin, V1)).toBe(true);
    expect(canManage(admin, V2)).toBe(true);
    expect(scopedVenueIds(admin)).toBeNull();
    expect(rolesAt(admin, V1)).toEqual([]);
  });

  it('limits staff to their theatres and managing to manager roles', () => {
    expect(scopedVenueIds(staff)).toEqual([V1, V2]);
    expect(scopeIncludes(staff, V2)).toBe(true);
    expect(scopeIncludes(staff, 'other')).toBe(false);
    expect(canManage(staff, V1)).toBe(true);
    expect(canManage(staff, V2)).toBe(false);
    expect(rolesAt(staff, V2)).toEqual(['BOX_OFFICE', 'SCANNER']);
  });
});

describe('venue cursor', () => {
  it('round-trips', () => {
    const cursor = { name: 'PVR: Nexus, Koramangala', id: V1 };
    expect(decodeVenueCursor(encodeVenueCursor(cursor))).toEqual(cursor);
    expect(decodeVenueCursor(undefined)).toBeNull();
  });

  it.each([
    'garbage',
    Buffer.from('{"n":1}').toString('base64url'),
    Buffer.from('{"n":"a","i":"x"}').toString('base64url'),
  ])('rejects %s', (raw) => {
    expect(() => decodeVenueCursor(raw)).toThrow(DomainError);
  });
});

describe('validateSpec', () => {
  const spec = layoutSpecSchema.parse({
    hall: { widthM: 14, depthM: 12, heightM: 7 },
    screen: { widthM: 9, heightM: 4, bottomElevationM: 1 },
    sections: [
      {
        code: 'MAIN',
        name: 'Main',
        firstRowDistanceM: 4,
        rowPitchM: 1,
        seatWidthM: 0.55,
        riserM: 0.2,
        rows: [
          {
            label: 'A',
            blocks: [
              { seats: 2, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' },
              { seats: 8, category: 'REGULAR' },
            ],
          },
          { label: 'B', blocks: [{ seats: 10, category: 'PREMIUM' }], unsellableSeats: [3] },
        ],
      },
    ],
  });

  it('reports counts for a valid layout', () => {
    expect(validateSpec(spec, ['REGULAR', 'PREMIUM'])).toEqual({
      valid: true,
      seatCount: 20,
      sellableSeatCount: 19,
      wheelchairSpaces: 2,
      issues: [],
    });
  });

  it('flags categories the theatre does not have', () => {
    const report = validateSpec(spec, ['REGULAR']);
    expect(report.valid).toBe(false);
    expect(report.issues).toEqual([
      expect.objectContaining({
        code: 'UNKNOWN_CATEGORY',
        message: expect.stringContaining('PREMIUM'),
      }),
    ]);
  });

  it('includes geometry issues', () => {
    const tight = layoutSpecSchema.parse({
      ...spec,
      hall: { ...spec.hall, widthM: 5 },
      screen: { ...spec.screen, widthM: 4 },
    });
    expect(validateSpec(tight, ['REGULAR', 'PREMIUM']).issues.map((i) => i.code)).toContain(
      'OUT_OF_BOUNDS',
    );
  });
});
