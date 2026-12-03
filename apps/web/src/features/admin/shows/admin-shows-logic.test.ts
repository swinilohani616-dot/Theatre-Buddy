import { describe, expect, it } from 'vitest';
import { buildSeatModel } from '../../seat-map/model';
import { CATEGORIES, makeLayout, makeSeatMap } from '../../../test/layout-fixture';
import { searchFromParams, searchToParams, toBookingsQuery } from '../bookings/search';
import {
  CAT_REGULAR,
  EVENT_ID,
  HALL_ID,
  showDetail,
  showItem,
  VENUE_ID,
  OTHER_VENUE_ID,
} from './admin-fixtures';
import { filtersFromParams, toShowsQuery } from './list/useShowFilters';
import {
  commonVenue,
  paiseToRupees,
  parsePriceDraft,
  rupeesToPaise,
  skipReasonText,
} from './model';
import { emptyDraft, validateSchedule } from './schedule/schedule-form';
import { blockableSplit, inspectSeat, monitorPrices } from './seats/monitor-model';

describe('prices in rupees', () => {
  it('converts rupees to paise without floating point', () => {
    expect(rupeesToPaise('250')).toBe(25000);
    expect(rupeesToPaise('199.5')).toBe(19950);
    expect(rupeesToPaise(' 0.07 ')).toBe(7);
    expect(rupeesToPaise('1.005')).toBeNull();
    expect(rupeesToPaise('-5')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
    expect(paiseToRupees(25000)).toBe('250');
    expect(paiseToRupees(19905)).toBe('199.05');
  });

  it('keeps blank categories out and reports invalid ones', () => {
    expect(parsePriceDraft({ a: '250', b: '', c: 'x' })).toEqual({
      prices: [{ categoryId: 'a', amountMinor: 25000 }],
      errors: { c: expect.stringContaining('rupees') },
    });
  });

  it('allows bulk price edits only within one theatre', () => {
    expect(commonVenue([showItem(), showItem()])).toEqual({ venueId: VENUE_ID });
    const other = showItem({ venue: { id: OTHER_VENUE_ID, name: 'X', timezone: 'Asia/Kolkata' } });
    expect(commonVenue([showItem(), other])).toHaveProperty('error');
    expect(commonVenue([])).toHaveProperty('error');
  });
});

describe('schedule preview wording', () => {
  const base = {
    startsAt: '2026-12-20T13:00:00.000Z',
    endsAt: '2026-12-20T15:00:00.000Z',
    localDate: '2026-12-20',
    localTime: '18:30',
  };
  it('names the show a slot clashes with, in the theatre time zone', () => {
    expect(
      skipReasonText(
        {
          ...base,
          skipReason: 'HALL_OVERLAP',
          clashesWith: { showId: 'x', eventTitle: 'Dune', startsAt: '2026-12-20T12:30:00.000Z' },
        },
        'Asia/Kolkata',
      ),
    ).toBe('Clashes with Dune at 6:00 pm');
    expect(skipReasonText({ ...base, skipReason: null, clashesWith: null }, 'Asia/Kolkata')).toBe(
      null,
    );
    expect(
      skipReasonText({ ...base, skipReason: 'IN_THE_PAST', clashesWith: null }, 'Asia/Kolkata'),
    ).toBe('In the past');
  });
});

describe('scheduler validation', () => {
  const valid = {
    ...emptyDraft('2026-12-20'),
    venueId: VENUE_ID,
    hallId: HALL_ID,
    eventId: EVENT_ID,
    format: '2D' as const,
    endDate: '2026-12-26',
    times: ['10:00', '18:30'],
  };

  it('builds the API request from a valid draft', () => {
    const result = validateSchedule({ ...valid, prices: { [CAT_REGULAR]: '250' } });
    expect(result).toEqual({
      ok: true,
      request: expect.objectContaining({
        hallId: HALL_ID,
        times: ['10:00', '18:30'],
        prices: [{ categoryId: CAT_REGULAR, amountMinor: 25000 }],
      }),
    });
  });

  it('reports missing fields, bad times, reversed dates and bad prices', () => {
    const result = validateSchedule({
      ...emptyDraft('2026-12-20'),
      endDate: '2026-12-19',
      times: ['25:00'],
      daysOfWeek: [],
      prices: { 'cat-regular': 'free' },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors)).toEqual(
      expect.arrayContaining([
        'venueId',
        'hallId',
        'eventId',
        'format',
        'times.0',
        'daysOfWeek',
        'endDate',
        'price:cat-regular',
      ]),
    );
  });
});

describe('list filters', () => {
  it('reads filters from the URL and drops unknown statuses', () => {
    const filters = filtersFromParams(new URLSearchParams(`venueId=${VENUE_ID}&status=NOPE`));
    expect(filters).toMatchObject({ venueId: VENUE_ID, status: '' });
    expect(toShowsQuery(filters)).toEqual({ venueId: VENUE_ID });
  });
});

describe('bookings search', () => {
  it('round-trips through the URL and validates with the API schema', () => {
    const search = searchFromParams(new URLSearchParams('ref=tb7k3m9q&email=asha'));
    expect(searchToParams(search).toString()).toBe('ref=tb7k3m9q&email=asha');
    expect(toBookingsQuery(search)).toEqual({
      ok: true,
      query: { ref: 'tb7k3m9q', email: 'asha' },
    });
    expect(toBookingsQuery({ ...search, ref: 'no!' })).toEqual({
      ok: false,
      errors: { ref: expect.stringContaining('6 to 12') },
    });
  });
});

describe('seat monitor logic', () => {
  it('prices every category so only blocked or unsellable seats show as X', () => {
    const show = showDetail({ prices: [], categories: CATEGORIES });
    const prices = monitorPrices(show);
    expect(prices.map((p) => p.price.amountMinor)).toEqual([0, 0]);
    const layout = makeLayout();
    const model = buildSeatModel(layout, makeSeatMap(layout, { B5: 'X' }), prices);
    expect(model.byId.get('seat-B4')?.state).toBe('A');
    expect(model.byId.get('seat-B5')?.state).toBe('X');
  });

  it('splits a selection into seats to block and seats to unblock', () => {
    const states: Record<string, string> = { a: 'A', b: 'X', c: 'B', d: 'H' };
    expect(blockableSplit(['a', 'b', 'c', 'd'], (id) => states[id])).toEqual({
      blockable: ['a'],
      unblockable: ['b'],
      other: ['c', 'd'],
    });
  });

  it('describes a seat from the occupancy list', () => {
    const layout = makeLayout();
    const model = buildSeatModel(
      layout,
      makeSeatMap(layout, { B5: 'B' }),
      monitorPrices(showDetail({ categories: CATEGORIES })),
    );
    const seat = model.byId.get('seat-B5')!;
    const detail = {
      state: 'B' as const,
      seatId: seat.id,
      label: 'B5',
      bookingId: 'bk',
      bookingRef: 'TB7K3M9Q',
      customerEmail: 'a@b.c',
    };
    expect(inspectSeat(seat, true, new Map([[seat.id, detail]]))).toEqual({
      kind: 'occupied',
      seat,
      detail,
    });
    expect(inspectSeat(seat, true, new Map()).kind).toBe('loading');
    expect(inspectSeat(seat, false, new Map()).kind).toBe('unsellable');
  });
});
