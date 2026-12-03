import { describe, expect, it } from 'vitest';
import {
  claimSeats,
  exceedsSeatLimit,
  normalizeSeatIds,
  seatChanges,
  type LockedSeat,
} from '../domain/hold-policy.js';

const row = (seatId: string, over: Partial<LockedSeat> = {}): LockedSeat => ({
  seatId,
  status: 'AVAILABLE',
  holdId: null,
  available: true,
  ...over,
});

describe('claimSeats', () => {
  it('takes available seats and reports missing and unavailable ones', () => {
    const claim = claimSeats(
      ['a', 'b', 'c', 'd'],
      [
        row('a'),
        row('b', { status: 'HELD', holdId: 'h1', available: false }),
        row('c', { status: 'BOOKED', available: false }),
      ],
    );
    expect(claim).toMatchObject({ missing: ['d'], unavailable: ['b', 'c'], toTake: ['a'] });
  });

  it('takes over seats of lapsed holds and names those holds once', () => {
    const lapsed = { status: 'HELD' as const, holdId: 'old', available: true };
    const claim = claimSeats(['a', 'b'], [row('a', lapsed), row('b', lapsed)]);
    expect(claim.toTake).toEqual(['a', 'b']);
    expect(claim.takenOverHoldIds).toEqual(['old']);
  });

  it('when replacing, keeps own seats, releases unwanted ones and takes new ones', () => {
    const mine = { status: 'HELD' as const, holdId: 'me', available: false };
    const claim = claimSeats(['b', 'c'], [row('a', mine), row('b', mine), row('c')], 'me');
    expect(claim).toMatchObject({ kept: ['b'], toRelease: ['a'], toTake: ['c'], unavailable: [] });
  });

  it('never treats blocked seats as available', () => {
    const claim = claimSeats(['x'], [row('x', { status: 'BLOCKED', available: false })]);
    expect(claim.unavailable).toEqual(['x']);
  });
});

describe('helpers', () => {
  it('enforces the 10-seat limit', () => {
    expect(exceedsSeatLimit(10)).toBe(false);
    expect(exceedsSeatLimit(11)).toBe(true);
  });

  it('normalises seat sets to the lock order', () => {
    expect(normalizeSeatIds(['B', 'a', 'b'])).toEqual(['a', 'b']);
  });

  it('lists releases before takes in a delta', () => {
    expect(seatChanges(['n'], ['o'])).toEqual([
      ['o', 'A'],
      ['n', 'H'],
    ]);
  });
});
