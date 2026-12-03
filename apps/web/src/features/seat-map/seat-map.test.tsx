import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SHOW, SHOW_ID, PUNE } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { mockApi, renderRoute } from '../../test/render';

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };

function setup(seatMaps = [makeSeatMap(layout, { B6: 'B', C6: 'H', C1: 'X' })]) {
  let call = 0;
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: () => ({
      body: seatMaps[Math.min(call++, seatMaps.length - 1)],
    }),
  });
  return renderRoute(`/shows/${SHOW_ID}`);
}

const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const panel = () => screen.getByRole('complementary', { name: 'Your selection' });

describe('seat map', () => {
  it('draws every seat as an accessible button with its state', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map, 32 seats/ });
    expect(
      screen.getByRole('button', { name: 'Row B, seat 5, Premium, ₹350.00, available' }),
    ).toBeTruthy();
    expect(seat('B6').getAttribute('aria-label')).toBe('Row B, seat 6, Premium, booked');
    expect(seat('B6').getAttribute('aria-disabled')).toBe('true');
    expect(seat('C6').getAttribute('aria-label')).toContain('being booked by someone else');
    expect(seat('A1').getAttribute('aria-label')).toContain('wheelchair space');
    // Exactly one seat is in the tab order (roving focus).
    expect(document.querySelectorAll('[data-seat][tabindex="0"]')).toHaveLength(1);
  });

  it('selects seats, totals the price and says whether they are together', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(seat('B4'));
    fireEvent.click(seat('B5'));
    expect(seat('B5').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('2 seats: B4–B5')).toBeTruthy();
    expect(within(panel()).getByText('₹700.00')).toBeTruthy();
    expect(within(panel()).getByText('Your seats are together.')).toBeTruthy();

    fireEvent.click(seat('B3')); // across the aisle
    expect(within(panel()).getByText('Your seats are in 2 separate groups.')).toBeTruthy();
    expect(within(panel()).getByText('₹900.00')).toBeTruthy();

    fireEvent.click(within(panel()).getByRole('button', { name: 'Clear selection' }));
    expect(within(panel()).getByText('No seats selected yet')).toBeTruthy();
  });

  it('explains why an unavailable seat cannot be chosen', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(seat('B6'));
    expect(seat('B6').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe('B6 is not available.');
  });

  it('stops at the per-booking limit', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    const labels = ['B1', 'B2', 'B3', 'B4', 'B5', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12'];
    for (const label of labels) fireEvent.click(seat(label));
    expect(seat('B12').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe(
      'You can choose up to 10 seats in one booking.',
    );
    expect(within(panel()).getByText(/^10 seats:/)).toBeTruthy();
  });

  it('works from the keyboard', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    const start = seat('A2');
    start.focus();
    fireEvent.keyDown(start, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(seat('A3'));
    // The screen is drawn at the bottom: up moves to the row behind (B), down back to A.
    fireEvent.keyDown(seat('A3'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(seat('A3'));
    fireEvent.keyDown(seat('A3'), { key: 'ArrowUp' });
    expect((document.activeElement as SVGGElement).dataset.seat).toMatch(/^B/);
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect((document.activeElement as SVGGElement).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: ' ' });
    expect((document.activeElement as SVGGElement).getAttribute('aria-pressed')).toBe('false');
  });

  it('drops a selected seat that someone else takes, and says so', async () => {
    setup([makeSeatMap(layout), makeSeatMap(layout, { B5: 'H' })]);
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(seat('B5'));
    fireEvent.click(seat('B4'));
    // Returning to the tab refreshes seat states (TanStack Query listens on window).
    window.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('B5 was just taken')).toBeTruthy();
    await waitFor(() => expect(seat('B5').getAttribute('aria-pressed')).toBe('false'));
    expect(within(panel()).getByText('1 seat: B4')).toBeTruthy();
  });

  it('zooms with the controls and shows seat details on hover', async () => {
    setup();
    const map = await screen.findByRole('group', { name: /Seat map/ });
    const widthBefore = Number(map.getAttribute('viewBox')!.split(' ')[2]);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const widthAfter = Number(map.getAttribute('viewBox')!.split(' ')[2]);
    expect(widthAfter).toBeCloseTo(widthBefore / 1.5, 5);
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole hall' }));
    expect(Number(map.getAttribute('viewBox')!.split(' ')[2])).toBeCloseTo(widthBefore, 5);

    fireEvent.pointerEnter(seat('C9'));
    const details = within(panel());
    expect(details.getByText('Row C, seat 9')).toBeTruthy();
    expect(details.getByText(/\/ 100$/)).toBeTruthy();
    expect(details.getByText(/ m$/)).toBeTruthy();
  });

  it('shows a legend with category prices and every seat state', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    const categories = screen.getByRole('list', { name: 'Seat categories' });
    expect(categories.textContent).toContain('Regular ₹200.00');
    const states = screen.getByRole('list', { name: 'Seat states' }).textContent;
    for (const state of [
      'Your selection',
      'Someone is booking',
      'Booked',
      'Not for sale',
      'Wheelchair space',
    ]) {
      expect(states).toContain(state);
    }
  });
});
