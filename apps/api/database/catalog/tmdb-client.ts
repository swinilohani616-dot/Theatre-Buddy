/**
 * TMDB API v3 client (https://developer.themoviedb.org/reference). Free for non-commercial use
 * with attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB."
 * Authenticates with an API Read Access Token (env TMDB_API_READ_TOKEN, never committed).
 * Posters may be hotlinked from image.tmdb.org with that attribution; never download them.
 */
import { z } from 'zod';
import { fetchJson, type FetchLike } from './http.js';

export const TMDB_API_BASE = 'https://api.themoviedb.org/3';
export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
export const TMDB_ATTRIBUTION =
  'This product uses the TMDB API but is not endorsed or certified by TMDB.';

const nowPlayingMovieSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  original_title: z.string(),
  original_language: z.string(),
  release_date: z.string().default(''),
  poster_path: z.string().nullable().default(null),
});
/** A title from now_playing or search results. */
export type TmdbMovieSummary = z.infer<typeof nowPlayingMovieSchema>;
export type TmdbNowPlayingMovie = z.infer<typeof nowPlayingMovieSchema>;

export const nowPlayingResponseSchema = z.object({
  page: z.number().int(),
  total_pages: z.number().int(),
  results: z.array(nowPlayingMovieSchema),
});

export const searchResponseSchema = nowPlayingResponseSchema;

export const movieDetailsSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  original_title: z.string(),
  original_language: z.string(),
  release_date: z.string().default(''),
  runtime: z.number().int().nullable().default(null),
  overview: z.string().default(''),
  poster_path: z.string().nullable().default(null),
  genres: z.array(z.object({ id: z.number().int(), name: z.string() })).default([]),
  release_dates: z
    .object({
      results: z.array(
        z.object({
          iso_3166_1: z.string(),
          release_dates: z.array(
            z.object({
              certification: z.string().default(''),
              type: z.number().int(),
              release_date: z.string().optional(),
            }),
          ),
        }),
      ),
    })
    .optional(),
  alternative_titles: z
    .object({ titles: z.array(z.object({ title: z.string() })).default([]) })
    .optional(),
  credits: z
    .object({
      cast: z.array(z.object({ name: z.string(), order: z.number().int().optional() })).default([]),
      crew: z.array(z.object({ name: z.string(), job: z.string() })).default([]),
    })
    .optional(),
});
export type TmdbMovieDetails = z.infer<typeof movieDetailsSchema>;

export interface TmdbClientOptions {
  token: string;
  fetch?: FetchLike;
  baseUrl?: string;
  timeoutMs?: number;
}

export interface TmdbClient {
  nowPlaying(region: string, page?: number): Promise<z.infer<typeof nowPlayingResponseSchema>>;
  /** All pages of now-playing titles for a region (bounded by `maxPages`). */
  allNowPlaying(region: string, maxPages?: number): Promise<TmdbNowPlayingMovie[]>;
  /** Title search, optionally narrowed to a release year. */
  searchMovies(query: string, year?: number): Promise<TmdbMovieSummary[]>;
  movieDetails(id: number): Promise<TmdbMovieDetails>;
}

export function createTmdbClient(options: TmdbClientOptions): TmdbClient {
  if (!options.token.trim()) throw new Error('A TMDB API read access token is required');
  const fetchFn = options.fetch ?? fetch;
  const base = options.baseUrl ?? TMDB_API_BASE;
  const init = {
    headers: { Authorization: `Bearer ${options.token}` },
    timeoutMs: options.timeoutMs ?? 20_000,
  };

  const client: TmdbClient = {
    nowPlaying: (region, page = 1) =>
      fetchJson(
        fetchFn,
        `${base}/movie/now_playing?${new URLSearchParams({ region, language: 'en-US', page: String(page) }).toString()}`,
        nowPlayingResponseSchema,
        init,
      ),
    async allNowPlaying(region, maxPages = 5) {
      const first = await client.nowPlaying(region, 1);
      const movies = [...first.results];
      for (let page = 2; page <= Math.min(first.total_pages, maxPages); page++) {
        movies.push(...(await client.nowPlaying(region, page)).results);
      }
      return movies;
    },
    async searchMovies(query, year) {
      const params = new URLSearchParams({ query, language: 'en-US', include_adult: 'false' });
      if (year) params.set('year', String(year));
      const body = await fetchJson(
        fetchFn,
        `${base}/search/movie?${params.toString()}`,
        searchResponseSchema,
        init,
      );
      return body.results;
    },
    movieDetails: (id) =>
      fetchJson(
        fetchFn,
        `${base}/movie/${id}?${new URLSearchParams({ append_to_response: 'release_dates,credits,alternative_titles', language: 'en-US' }).toString()}`,
        movieDetailsSchema,
        init,
      ),
  };
  return client;
}

/** CBFC certificate from TMDB's India release dates, normalised to booking-site style ("UA16+"). */
export function indianCertification(details: TmdbMovieDetails): string | null {
  const india = details.release_dates?.results.find((r) => r.iso_3166_1 === 'IN');
  // Prefer theatrical releases (type 3), then limited theatrical (2), then anything certified.
  const ranked = [...(india?.release_dates ?? [])]
    .filter((r) => r.certification.trim())
    .sort((a, b) => rank(a.type) - rank(b.type));
  const raw = ranked[0]?.certification;
  return raw ? normaliseCertification(raw) : null;
}

const rank = (type: number) => (type === 3 ? 0 : type === 2 ? 1 : 2);

export function normaliseCertification(raw: string): string {
  // "U/A 16+" and "UA 16+" are the same CBFC rating; booking sites print "UA16+".
  return raw
    .replace(/[\s/]+/g, '')
    .toUpperCase()
    .slice(0, 10);
}

export function posterUrl(posterPath: string | null): string | null {
  return posterPath ? `${TMDB_POSTER_BASE}${posterPath}` : null;
}

export const LANGUAGES: Record<string, string> = {
  hi: 'Hindi',
  kn: 'Kannada',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  en: 'English',
  mr: 'Marathi',
  bn: 'Bengali',
  ja: 'Japanese',
  ko: 'Korean',
};

/** ISO 639-1 code to the English language name used in the catalog. */
export function languageName(code: string): string {
  return LANGUAGES[code] ?? code.toUpperCase();
}
