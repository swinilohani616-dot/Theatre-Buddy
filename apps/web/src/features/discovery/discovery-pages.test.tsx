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
    // Cards show the certificate and the language under the title.
    const card = screen.getByRole('link', { name: /The Midnight Projector/ });
    expect(card.textContent).toContain('UA13+');
    expect(card.textContent).toContain('English');
    const call = requests.find((r) => r.path === '/api/v1/events')!;
    expect(call.search.get('cityId')).toBe(PUNE.id);
    expect(call.search.get('date')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('changes the date through the date strip and keeps it in the URL', async () => {
    const requests = mockApi({ ...cities, 'GET /api/v1/events': { body: page([MOVIE]) } });
    const { router } = renderRoute('/movies');
    await screen.findByText('The Midnight Projector'); // today's list has loaded
    fireEvent.click(screen.getByRole('button', { name: /^Tomorrow, / }));
    await waitFor(() => expect(router.state.location.search).toMatch(/^\?date=\d{4}-\d{2}-\d{2}$/));
    await waitFor(() => {
      const dates = requests
        .filter((r) => r.path === '/api/v1/events')
        .map((r) => r.search.get('date'));
      expect(new Set(dates).size).toBe(2);
    });
    expect(screen.getByRole('button', { name: /^Tomorrow, / }).getAttribute('aria-current')).toBe(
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

const SHOWS_BODY = {
  date: '2026-12-20',
  venues: [
    {
      venue: {
        id: VENUE.id,
        slug: VENUE.slug,
        name: VENUE.name,
        timezone: 'Asia/Kolkata',
        address: VENUE.address,
        amenities: VENUE.amenities,
        city: VENUE.city,
      },
      shows: [
        {
          id: SHOW_ID,
          startsAt: '2099-12-20T18:00:00Z',
          endsAt: '2099-12-20T20:08:00Z',
          format: '2D',
          status: 'ON_SALE',
          hall: { id: 'h1', name: 'Audi 1' },
          priceFrom: { amountMinor: 22000, currency: 'INR' },
          seatsAvailable: 120,
          seatsTotal: 200,
        },
        {
          id: '0190f0a0-0000-7000-8000-00000000s002',
          // 09:00 in India: a morning IMAX show that is almost full.
          startsAt: '2099-12-20T03:30:00Z',
          endsAt: '2099-12-20T05:38:00Z',
          format: 'IMAX',
          status: 'ON_SALE',
          hall: { id: 'h2', name: 'IMAX' },
          priceFrom: { amountMinor: 52000, currency: 'INR' },
          seatsAvailable: 4,
          seatsTotal: 200,
        },
      ],
    },
  ],
};

describe('MovieDetailPage', () => {
  it('shows the film hero with formats and a Book tickets action', async () => {
    mockApi({ ...cities, 'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL } });
    renderRoute('/movies/the-midnight-projector');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'The Midnight Projector' }),
    ).toBeTruthy();
    expect(screen.getByText('A projectionist finds a reel that plays tomorrow.')).toBeTruthy();
    const formats = screen.getByRole('list', { name: 'Formats' });
    expect(
      within(formats)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['2D', 'IMAX']);
    expect(screen.getByText('2h 8m')).toBeTruthy();
    expect(screen.getByText('Released 20 November 2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Book tickets' })).toBeTruthy();
  });

  it('asks for a format first when the film plays in several, then opens the show times', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': { body: SHOWS_BODY },
    });
    const { router } = renderRoute('/movies/the-midnight-projector');
    const book = await screen.findByRole('button', { name: 'Book tickets' });
    book.focus();
    fireEvent.click(book);

    const dialog = screen.getByRole('dialog', { name: 'Choose a format' });
    expect(
      within(dialog)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      '/movies/the-midnight-projector/shows?format=2D',
      '/movies/the-midnight-projector/shows?format=IMAX',
      '/movies/the-midnight-projector/shows',
    ]);
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Escape closes it and gives focus back to the button.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(book);

    fireEvent.click(book);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: /IMAX/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?format=IMAX'));
    expect(await screen.findByRole('link', { name: /9:00 am/ })).toBeTruthy();
    // The 2D show is filtered out by the chosen format.
    expect(screen.queryByRole('link', { name: /11:30 pm/ })).toBeNull();
  });

  it('sends old ?view=shows links to the show times address', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': { body: SHOWS_BODY },
    });
    const { router } = renderRoute('/movies/the-midnight-projector?view=shows&format=IMAX');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/movies/the-midnight-projector/shows'),
    );
    expect(router.state.location.search).toBe('?format=IMAX');
  });

  it('goes straight to the show times when there is one format', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': {
        body: { ...MOVIE_DETAIL, formats: ['2D'] },
      },
    });
    renderRoute('/movies/the-midnight-projector');
    const book = await screen.findByRole('link', { name: 'Book tickets' });
    expect(book.getAttribute('href')).toBe('/movies/the-midnight-projector/shows');
  });

  it('sends old film links with a date to the show times page', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': { body: SHOWS_BODY },
    });
    const { router } = renderRoute('/movies/the-midnight-projector?date=2026-12-20');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/movies/the-midnight-projector/shows'),
    );
    expect(router.state.location.search).toBe('?date=2026-12-20');
  });

  it('shows the not-found page for unknown movies', async () => {
    mockApi(cities);
    renderRoute('/movies/no-such-film');
    expect(await screen.findByRole('heading', { name: "This page doesn't exist" })).toBeTruthy();
  });
});

describe('ShowtimesPage', () => {
  it("lists time chips by cinema in the cinema's time zone, with availability", async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': { body: SHOWS_BODY },
    });
    renderRoute('/movies/the-midnight-projector/shows');
    expect(
      await screen.findByRole('heading', { level: 1, name: /The Midnight Projector/ }),
    ).toBeTruthy();
    expect(await screen.findByRole('heading', { level: 3, name: 'Galaxy Central' })).toBeTruthy();
    expect(screen.getByText('18 Demo Market Road')).toBeTruthy();

    const late = screen.getByRole('link', { name: /11:30 pm/ });
    expect(late.getAttribute('href')).toBe(`/shows/${SHOW_ID}`);
    expect(late.getAttribute('aria-label')).toBe('11:30 pm, 2D, Audi 1, from ₹220.00');
    expect(late.getAttribute('data-availability')).toBe('available');

    const morning = screen.getByRole('link', { name: /9:00 am/ });
    expect(morning.getAttribute('aria-label')).toBe(
      '9:00 am, IMAX, IMAX, Almost full, from ₹520.00',
    );
    // The state is written out, not only coloured.
    expect(morning.textContent).toContain('Almost full');
    expect(screen.getByText('Filling fast')).toBeTruthy(); // in the legend
  });

  it('filters by format, price and time of day, keeping them in the URL', async () => {
    mockApi({
      ...cities,
      'GET /api/v1/events/the-midnight-projector': { body: MOVIE_DETAIL },
      'GET /api/v1/events/the-midnight-projector/shows': { body: SHOWS_BODY },
    });
    const { router } = renderRoute('/movies/the-midnight-projector/shows');
    await screen.findByRole('link', { name: /11:30 pm/ });

    fireEvent.click(screen.getByRole('button', { name: 'Morning, before 12 pm' }));
    await waitFor(() => expect(router.state.location.search).toBe('?time=morning'));
    expect(screen.queryByRole('link', { name: /11:30 pm/ })).toBeNull();
    expect(screen.getByRole('link', { name: /9:00 am/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Under ₹200' }));
    expect(await screen.findByText('No shows match these filters')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.getByRole('link', { name: /11:30 pm/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    await waitFor(() => expect(router.state.location.search).toBe('?format=2D'));
    expect(screen.getByRole('button', { name: '2D' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('link', { name: /9:00 am/ })).toBeNull();
  });
});

describe('MoviesPage filters', () => {
  it('filters by language and genre on the page and by format on the server', async () => {
    const HINDI = {
      ...MOVIE,
      id: '0190f0a0-0000-7000-8000-00000000e002',
      slug: 'paper-lanterns',
      title: 'Paper Lanterns',
      language: 'Hindi',
      genres: ['Romance'],
    };
    const requests = mockApi({ ...cities, 'GET /api/v1/events': { body: page([MOVIE, HINDI]) } });
    const { router } = renderRoute('/movies');
    await screen.findByText('Paper Lanterns');

    fireEvent.click(screen.getByRole('button', { name: 'Hindi' }));
    await waitFor(() => expect(screen.queryByText('The Midnight Projector')).toBeNull());
    expect(router.state.location.search).toBe('?language=Hindi');

    fireEvent.click(screen.getByRole('button', { name: 'Hindi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mystery' }));
    await waitFor(() => expect(screen.queryByText('Paper Lanterns')).toBeNull());
    expect(screen.getByText('The Midnight Projector')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'IMAX' }));
    await waitFor(() =>
      expect(
        requests.some((r) => r.path === '/api/v1/events' && r.search.get('format') === 'IMAX'),
      ).toBe(true),
    );
  });
});

describe('TheatreDetailPage', () => {
  it('shows the date strip and time chips per film', async () => {
    mockApi({
      ...cities,
      [`GET /api/v1/venues/${VENUE.slug}`]: {
        body: { ...VENUE, description: null, currency: 'INR', seatCategories: [] },
      },
      [`GET /api/v1/venues/${VENUE.slug}/shows`]: {
        body: {
          date: '2026-12-20',
          events: [{ event: MOVIE, shows: SHOWS_BODY.venues[0]!.shows }],
        },
      },
    });
    renderRoute(`/theatres/${VENUE.slug}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy Central' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Choose a date' })).toBeTruthy();
    expect(
      await screen.findByRole('heading', { level: 3, name: 'The Midnight Projector' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /11:30 pm/ }).getAttribute('href')).toBe(
      `/shows/${SHOW_ID}`,
    );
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
    fireEvent.change(screen.getByLabelText('Search for movies and cinemas'), {
      target: { value: 'midnight' },
    });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(await screen.findByRole('heading', { name: 'Results for “midnight”' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Movies' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Cinemas' })).toBeTruthy();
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
