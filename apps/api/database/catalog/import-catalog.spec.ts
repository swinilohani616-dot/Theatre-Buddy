import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/platform/config/load-config.js';
import { findOnTmdb, loadTmdb } from './import-catalog.js';
import { loadResearch } from './research.js';
import type { TmdbClient, TmdbMovieDetails, TmdbMovieSummary } from './tmdb-client.js';

const research = loadResearch();
const movie = (id: string) => research.movies.find((m) => m.id === id)!;

afterEach(() => vi.unstubAllGlobals());

describe('loadTmdb', () => {
  it.each([undefined, '', '   ', '\n'])(
    'treats a missing or blank token (%j) as not set and makes no request',
    async (token) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const outcome = await loadTmdb(research, token);
      expect(outcome).toEqual({
        used: false,
        reason: 'TMDB_API_READ_TOKEN not set: researched film list used',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('falls back to research when TMDB fails, without echoing the token', async () => {
    const outcome = await loadTmdb(research, 'secret-token-value', {
      fetch: () => Promise.resolve(new Response('{}', { status: 401 })),
    });
    expect(outcome.used).toBe(false);
    expect(JSON.stringify(outcome)).not.toContain('secret-token-value');
  });
});

describe('TMDB_API_READ_TOKEN and the app config', () => {
  it.each(['', '   ', 'some-token'])(
    'never affects API / worker config validation (%j)',
    (value) => {
      const env = { DATABASE_URL: 'postgres://u:p@localhost:5433/db', TMDB_API_READ_TOKEN: value };
      expect(() => loadConfig(env)).not.toThrow();
      expect(JSON.stringify(loadConfig(env))).not.toContain('some-token');
    },
  );
});

describe('findOnTmdb', () => {
  const summary = (id: number, title: string, language = 'en'): TmdbMovieSummary => ({
    id,
    title,
    original_title: title,
    original_language: language,
    release_date: '2026-11-13',
    poster_path: null,
  });
  const details = (s: TmdbMovieSummary, alternatives: string[] = []): TmdbMovieDetails => ({
    ...s,
    runtime: 120,
    overview: '',
    genres: [],
    alternative_titles: { titles: alternatives.map((title) => ({ title })) },
  });

  function fakeClient(search: TmdbMovieSummary[], alternatives: Record<number, string[]> = {}) {
    return {
      nowPlaying: vi.fn(),
      allNowPlaying: vi.fn(),
      searchMovies: vi.fn(() => Promise.resolve(search)),
      movieDetails: vi.fn((id: number) =>
        Promise.resolve(
          details(
            search.find((s) => s.id === id)!,
            alternatives[id],
          ),
        ),
      ),
    } satisfies TmdbClient;
  }

  it('uses a now-playing match without searching', async () => {
    const client = fakeClient([summary(1, 'Wildwood')]);
    const found = await findOnTmdb(client, movie('wildwood-2026'), [summary(1, 'Wildwood')]);
    expect(found?.id).toBe(1);
    expect(client.searchMovies).not.toHaveBeenCalled();
  });

  it('searches when the film is not in now-playing, and checks alternative titles', async () => {
    const client = fakeClient([summary(5, 'Other'), summary(6, 'Kaadu Kathe', 'en')], {
      6: ['Wildwood'],
    });
    const found = await findOnTmdb(client, movie('wildwood-2026'), []);
    expect(found?.id).toBe(6);
  });

  it('returns null when nothing matches title, language and year', async () => {
    const client = fakeClient([summary(9, 'Wildwood', 'fr')]);
    expect(await findOnTmdb(client, movie('wildwood-2026'), [])).toBeNull();
  });
});
