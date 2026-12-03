import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MOVIE, MOVIE_DETAIL, page, PUNE, SHOW, SHOW_ID, VENUE } from '../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../test/render';

const cities = { 'GET /api/v1/cities': { body: [PUNE] } };

describe('MoviesPage', () => {
  it('lists movies for the selected city and date', async () => {
    const requests = mockApi({ ...cities, 'GET /api/v1/events': { body: page([MOVIE]) } });
    renderRoute('/movies');
    expect(await screen.findByRole('heading', { name: 'Movies in Pune' })).toBeTruthy();
    expect(await screen.findByText('The Midnight Projector')).toBeTruthy();
    expect(screen.getByText('UA13+, English, 2h 8m')).toBeTruthy();
    const call = requests.find((r) => r.path === '/api/v1/events')!;
    expect(call.search.get('cityId')).toBe(PUNE.id);
    expect(call.search.get('date')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('changes the date through the date strip and keeps it in the URL', async () => {
    const requests = mockApi({ ...cities, 'GET /api/v1/events': { body: page([MOVIE]) } });
    const { router } = renderRoute('/movies');
    await screen.findByText('The Midnight Projector'); // today's list has loaded
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    await waitFor(() => expect(router.state.location.search).toMatch(/^\?date=\d{4}-\d{2}-\d{2}$/));
    await waitFor(() => {
      const dates = requests
        .filter((r) => r.path === '/api/v1/events')
        .map((r) => r.search.get('date'));
      expect(new Set(dates).size).toBe(2);
    });
    expect(screen.getByRole('button', { name: 'Tomorrow' }).getAttribute('aria-current')).toBe(
      'date',
    );
  });

  it('shows an empty state and an error state with retry', async () => {
    mockApi({ ...cities, 'GET /api/v1/events': { body: page([]) } });
    renderRoute('/movies');
    expect(await screen.findByText('Nothing is showing today')).toBeTruthy();
  });

  it('offers a retry when loading fails', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events': problem(500, 'INTERNAL', { title: 'An unexpected error occurred' }),
    });
    renderRoute('/movies');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("This couldn't be loaded");
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('MovieDetailPage', () => {
  it("lists show times by theatre in the theatre's time zone", async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': {
        body: {
          date: '2026-12-20',
          venues: [
            {
              venue: {
                id: VENUE.id,
                slug: VENUE.slug,
                name: VENUE.name,
                timezone: 'Asia/Kolkata',
                city: VENUE.city,
              },
              shows: [
                {
                  id: SHOW_ID,
                  startsAt: '2026-12-20T18:00:00Z',
                  endsAt: '2026-12-20T20:08:00Z',
                  format: '2D',
                  status: 'ON_SALE',
                  hall: { id: 'h1', name: 'Audi 1' },
                  priceFrom: { amountMinor: 22000, currency: 'INR' },
                },
              ],
            },
          ],
        },
      },
    });
    renderRoute('/movies/the-midnight-projector');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'The Midnight Projector' }),
    ).toBeTruthy();
    expect(screen.getByText('A projectionist finds a reel that plays tomorrow.')).toBeTruthy();
    expect(screen.getByText('Showing in 2D, IMAX')).toBeTruthy();
    const time = await screen.findByRole('link', { name: /11:30 pm/ });
    expect(time.getAttribute('href')).toBe(`/shows/${SHOW_ID}`);
    expect(time.textContent).toContain('from ₹220.00');
  });

  it('shows the not-found page for unknown movies', async () => {
    mockApi(cities);
    renderRoute('/movies/no-such-film');
    expect(await screen.findByRole('heading', { name: "This page doesn't exist" })).toBeTruthy();
  });
});

describe('TheatresPage', () => {
  it('filters by amenity and reflects it in the URL', async () => {
    const requests = mockApi({ ...cities, 'GET /api/v1/venues': { body: page([VENUE]) } });
    const { router } = renderRoute('/theatres');
    expect(await screen.findByRole('link', { name: 'Galaxy Central' })).toBeTruthy();
    expect(screen.getByText('From ₹220.00')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Recliners' }));
    await waitFor(() => expect(router.state.location.search).toBe('?amenities=RECLINERS'));
    expect(screen.getByRole('button', { name: 'Recliners' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await waitFor(() =>
      expect(
        requests.some(
          (r) => r.path === '/api/v1/venues' && r.search.get('amenities') === 'RECLINERS',
        ),
      ).toBe(true),
    );
  });
});

describe('ShowPage without a seat layout', () => {
  it('shows the time in the theatre time zone, prices, and an honest message', async () => {
    mockApi({ ...cities, [`GET /api/v1/shows/${SHOW_ID}`]: { body: SHOW } });
    renderRoute(`/shows/${SHOW_ID}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sun, 20 Dec, 11:30 pm' }),
    ).toBeTruthy();
    expect(screen.getByText('Regular')).toBeTruthy();
    expect(screen.getByText('₹550.00')).toBeTruthy();
    expect(screen.getByText("Seat selection isn't available for this show yet")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /book|reserve/i })).toBeNull();
  });
});

describe('header search', () => {
  it('searches movies and theatres from any page', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events': { body: page([]) },
      'GET /api/v1/search': { body: { events: [MOVIE], venues: [VENUE] } },
    });
    const { router } = renderRoute('/');
    fireEvent.change(screen.getByLabelText('Search movies and theatres'), {
      target: { value: 'midnight' },
    });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(await screen.findByRole('heading', { name: 'Results for “midnight”' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Movies' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Theatres' })).toBeTruthy();
  });

  it('remembers the chosen city', async () => {
    const MUMBAI = {
      ...PUNE,
      id: '0190f0a0-0000-7000-8000-00000000c002',
      slug: 'mumbai',
      name: 'Mumbai',
    };
    mockApi({
      'GET /api/v1/cities': { body: [PUNE, MUMBAI] },
      'GET /api/v1/events': { body: page([]) },
    });
    renderRoute('/movies');
    const select = await screen.findByLabelText('City');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Mumbai' })).toBeTruthy());
    fireEvent.change(select, { target: { value: MUMBAI.id } });
    expect(await screen.findByRole('heading', { name: 'Movies in Mumbai' })).toBeTruthy();
    expect(localStorage.getItem('tb.cityId')).toBe(MUMBAI.id);
  });
});
