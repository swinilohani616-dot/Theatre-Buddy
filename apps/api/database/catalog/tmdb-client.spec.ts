import { describe, expect, it, vi } from 'vitest';
import {
  createTmdbClient,
  indianCertification,
  languageName,
  movieDetailsSchema,
  normaliseCertification,
  posterUrl,
} from './tmdb-client.js';

const TOKEN = 'test-token-not-real';
const json = (value: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(value), { status }));
const movie = (id: number, title: string) => ({
  id,
  title,
  original_title: title,
  original_language: 'en',
  release_date: '2026-11-20',
  poster_path: `/p${id}.jpg`,
});

describe('TMDB client', () => {
  it('requires a token', () => {
    expect(() => createTmdbClient({ token: '  ' })).toThrow(/token/);
  });

  it('sends the bearer token and reads every now-playing page for India', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return json({ page, total_pages: 2, results: [movie(page, `Film ${page}`)] });
    });
    const client = createTmdbClient({ token: TOKEN, fetch: fetchMock });
    const movies = await client.allNowPlaying('IN');

    expect(movies.map((m) => m.title)).toEqual(['Film 1', 'Film 2']);
    const [url, init] = fetchMock.mock.calls[0]!;
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/3/movie/now_playing');
    expect(parsed.searchParams.get('region')).toBe('IN');
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    // The token is never put in the URL.
    expect(url).not.toContain(TOKEN);
  });

  it('caps pagination', async () => {
    const fetchMock = vi.fn(() => json({ page: 1, total_pages: 40, results: [] }));
    await createTmdbClient({ token: TOKEN, fetch: fetchMock }).allNowPlaying('IN', 3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('searches by title and year, and fetches details with release dates, credits and alternative titles', async () => {
    const fetchMock = vi.fn((url: string) =>
      url.includes('/search/')
        ? json({ page: 1, total_pages: 1, results: [movie(7, 'Wildwood')] })
        : json({ ...movie(7, 'Wildwood'), runtime: 132, overview: 'x', genres: [] }),
    );
    const client = createTmdbClient({ token: TOKEN, fetch: fetchMock });
    expect((await client.searchMovies('Wildwood', 2026))[0]!.id).toBe(7);
    const search = new URL(fetchMock.mock.calls[0]![0]);
    expect(search.pathname).toBe('/3/search/movie');
    expect(search.searchParams.get('query')).toBe('Wildwood');
    expect(search.searchParams.get('year')).toBe('2026');

    expect((await client.movieDetails(7)).runtime).toBe(132);
    const details = new URL(fetchMock.mock.calls[1]![0]);
    expect(details.pathname).toBe('/3/movie/7');
    expect(details.searchParams.get('append_to_response')).toBe(
      'release_dates,credits,alternative_titles',
    );
  });

  it('turns HTTP errors into readable errors without echoing the token', async () => {
    const client = createTmdbClient({ token: TOKEN, fetch: () => json({}, 401) });
    const error = await client.movieDetails(1).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(error?.message).toMatch(/401/);
    expect(error?.message).not.toContain(TOKEN);
  });
});

describe('TMDB helpers', () => {
  const details = (dates: { certification: string; type: number }[]) =>
    movieDetailsSchema.parse({
      ...movie(1, 'X'),
      release_dates: {
        results: [
          { iso_3166_1: 'US', release_dates: [{ certification: 'PG-13', type: 3 }] },
          { iso_3166_1: 'IN', release_dates: dates },
        ],
      },
    });

  it('reads the Indian theatrical certificate in booking-site style', () => {
    expect(
      indianCertification(
        details([
          { certification: '', type: 1 },
          { certification: 'A', type: 4 },
          { certification: 'U/A 16+', type: 3 },
        ]),
      ),
    ).toBe('UA16+');
    expect(indianCertification(details([]))).toBeNull();
    expect(normaliseCertification('UA 13+')).toBe('UA13+');
  });

  it('builds hotlinked poster URLs and language names', () => {
    expect(posterUrl('/abc.jpg')).toBe('https://image.tmdb.org/t/p/w500/abc.jpg');
    expect(posterUrl(null)).toBeNull();
    expect(languageName('kn')).toBe('Kannada');
    expect(languageName('xx')).toBe('XX');
  });
});
