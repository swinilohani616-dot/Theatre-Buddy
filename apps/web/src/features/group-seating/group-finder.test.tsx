import { fireEvent, screen, within } from '@testing-library/react';
import type { Recommendation } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { PUNE, SHOW, SHOW_ID } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { mockApi, problem, renderRoute, type MockRequest } from '../../test/render';

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };

function rec(labels: string[], extra: Partial<Recommendation> = {}): Recommendation {
  const row = labels[0]!.charAt(0);
  return {
    rank: 1,
    score: 0.9,
    kind: 'CONTIGUOUS',
    seatIds: labels.map((l) => `seat-${l}`),
    labels,
    blocks: [{ rowLabel: row, fromLabel: labels[0]!, toLabel: labels[labels.length - 1]! }],
    total: { amountMinor: 35000 * labels.length, currency: 'INR' },
    reasons: ['Side by side', 'Near the centre'],
    ...extra,
  };
}

function setup(
  reply: (req: MockRequest) => { status?: number; body: unknown },
  seatMap = makeSeatMap(layout, { B6: 'B' }),
) {
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: seatMap },
    [`POST /api/v1/shows/${SHOW_ID}/group-recommendations`]: reply,
  });
  renderRoute(`/shows/${SHOW_ID}`);
  return requests;
}

const response = (recommendations: Recommendation[], extra = {}) => ({
  body: { availabilityVersion: 1, fallbackUsed: false, recommendations, ...extra },
});
const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const panel = () => screen.getByRole('complementary', { name: 'Your selection' });

describe('group finder', () => {
  it('asks for the chosen group size and preference and lists suggestions', async () => {
    const requests = setup(() => response([rec(['B4', 'B5'])]));
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'More people' }));
    fireEvent.click(screen.getByRole('button', { name: 'Best view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find 3 seats together' }));

    const list = await screen.findByRole('list', { name: 'Suggested seats' });
    expect(within(list).getByText('B4–B5')).toBeTruthy();
    expect(within(list).getByText('₹700.00')).toBeTruthy();
    expect(within(list).getByText('Side by side, Near the centre')).toBeTruthy();
    const call = requests.find((r) => r.method === 'POST')!;
    expect(call.body).toEqual({ groupSize: 3, preference: 'BEST_VIEW', limit: 5 });
  });

  it('highlights a suggestion on the map while it is hovered', async () => {
    setup(() => response([rec(['C4', 'C5'])]));
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    const item = (await screen.findByText('C4–C5')).closest('li')!;
    const halo = (label: string) => seat(label).querySelector('rect[opacity="0.3"]');
    expect(halo('C4')).toBeNull();
    fireEvent.mouseEnter(item);
    expect(halo('C4')).not.toBeNull();
    expect(halo('C5')).not.toBeNull();
    expect(halo('C6')).toBeNull();
    fireEvent.mouseLeave(item.parentElement!);
    expect(halo('C4')).toBeNull();
  });

  it('selects a suggestion with one click', async () => {
    setup(() => response([rec(['C4', 'C5', 'C6'])]));
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose C4–C6' }));
    expect(seat('C5').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('3 seats: C4–C6')).toBeTruthy();
    expect(within(panel()).getByText('Your seats are together.')).toBeTruthy();
  });

  it('skips seats taken since the search and says so', async () => {
    setup(() => response([rec(['B5', 'B6'])])); // B6 is booked on the map
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose B5–B6' }));
    expect(screen.getByText('B6 was just taken')).toBeTruthy();
    expect(within(panel()).getByText('1 seat: B5')).toBeTruthy();
  });

  it('explains empty results, fallbacks and stale suggestions', async () => {
    let call = 0;
    setup(
      () => {
        call += 1;
        if (call === 1) return response([]);
        return response([rec(['B4', 'C4'], { kind: 'SPLIT' })], { fallbackUsed: true });
      },
      { ...makeSeatMap(layout), version: 2 },
    );
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    expect(await screen.findByText(/No seats fit a group of 2 right now/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    expect(await screen.findByText(/No row has 2 seats side by side/)).toBeTruthy();
    // The map is at version 2 but the suggestions were computed at version 1.
    expect(screen.getByText(/Seats have changed since this search/)).toBeTruthy();
  });

  it('reports when the show stops selling', async () => {
    setup(() => problem(410, 'SHOW_NOT_ON_SALE'));
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(screen.getByRole('button', { name: 'Find 2 seats together' }));
    expect(await screen.findByText('Tickets for this show are no longer on sale.')).toBeTruthy();
  });

  it('keeps the group size between 1 and 10', async () => {
    setup(() => response([]));
    await screen.findByRole('group', { name: /Seat map/ });
    const fewer = screen.getByRole('button', { name: 'Fewer people' });
    const more = screen.getByRole('button', { name: 'More people' });
    fireEvent.click(fewer);
    expect(fewer.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Find a seat' })).toBeTruthy();
    for (let i = 0; i < 12; i++) fireEvent.click(more);
    expect(more.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Find 10 seats together' })).toBeTruthy();
  });
});
