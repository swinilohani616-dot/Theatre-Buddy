/**
 * `pnpm catalog:import`: refreshes seeds/bengaluru-catalog.json from the public APIs.
 *
 *   - Cinemas: OpenStreetMap Overpass API (no key) for real coordinates, OSM ids and screen
 *     counts of the researched cinemas. A cinema OSM does not have keeps its approximate
 *     researched position, marked `approximate`.
 *   - Films: TMDB now-playing for India (needs TMDB_API_READ_TOKEN). Without a token, or if
 *     TMDB fails, the researched film list is used as is (posters stay null).
 *   - Showtimes and seat maps have no public API (BookMyShow and District are partner-only and
 *     are not scraped): the seed generates schedules and builds layouts from researched facts.
 *
 * Network access happens only here. Review the diff of the snapshot before committing it.
 */
import { pathToFileURL } from 'node:url';
import {
  buildSnapshot,
  isSameFilm,
  matchFilm,
  type OverpassOutcome,
  type TmdbOutcome,
} from './build-snapshot.js';
import { SNAPSHOT_FILE, writeJson } from './files.js';
import { fetchCinemas, type OverpassClientOptions } from './overpass-client.js';
import { loadResearch, type Research, type ResearchMovie } from './research.js';
import type { CatalogSnapshot } from './snapshot.js';
import {
  createTmdbClient,
  languageName,
  type TmdbClient,
  type TmdbClientOptions,
  type TmdbMovieDetails,
  type TmdbMovieSummary,
} from './tmdb-client.js';

export const TMDB_TOKEN_ENV = 'TMDB_API_READ_TOKEN';

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function loadOverpass(options: OverpassClientOptions = {}): Promise<OverpassOutcome> {
  try {
    const result = await fetchCinemas(undefined, options);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

export async function loadTmdb(
  research: Research,
  token: string | undefined,
  options: Omit<TmdbClientOptions, 'token'> = {},
): Promise<TmdbOutcome> {
  if (!token?.trim()) {
    return { used: false, reason: `${TMDB_TOKEN_ENV} not set: researched film list used` };
  }
  try {
    const client = createTmdbClient({ ...options, token });
    const nowPlaying = await client.allNowPlaying('IN');
    const details = new Map<string, TmdbMovieDetails>();
    const unmatched: string[] = [];
    // Only the films confirmed showing in Bengaluru are enriched; other India-wide
    // now-playing titles are not added (no Bengaluru showtimes were confirmed for them).
    for (const movie of research.movies.filter((m) => m.status === 'confirmed')) {
      const found = await findOnTmdb(client, movie, nowPlaying);
      if (found) details.set(movie.id, found);
      else unmatched.push(movie.title);
    }
    return { used: true, details, unmatched };
  } catch (error) {
    return {
      used: false,
      reason: `TMDB request failed (${describe(error)}): researched film list used`,
    };
  }
}

/**
 * Finds a researched film on TMDB: now-playing titles first, then a title search for the
 * release year (±1). Candidates must match title, original language and year; a candidate
 * whose main titles do not match is accepted if one of its alternative titles does.
 */
export async function findOnTmdb(
  client: TmdbClient,
  movie: ResearchMovie,
  nowPlaying: TmdbMovieSummary[],
): Promise<TmdbMovieDetails | null> {
  const direct = matchFilm(movie, nowPlaying);
  if (direct) return client.movieDetails(direct.id);

  const year = Number(movie.releaseDate.slice(0, 4));
  const seen = new Set<number>();
  const results: TmdbMovieSummary[] = [];
  const main = movie.title.split(/\s*:\s+/)[0]!;
  const queries = main === movie.title ? [movie.title] : [movie.title, main];
  for (const [query, y] of queries.flatMap((q) => [[q, year] as const, [q, undefined] as const])) {
    for (const r of await client.searchMovies(query, y)) {
      if (!seen.has(r.id)) results.push(r);
      seen.add(r.id);
    }
  }
  const byTitle = matchFilm(movie, results);
  if (byTitle) return client.movieDetails(byTitle.id);

  // Alternative titles (e.g. a dubbed release name): check plausible candidates only.
  const plausible = results
    .filter((r) => {
      const ry = Number(r.release_date.slice(0, 4));
      return (
        movie.languages.includes(languageName(r.original_language)) &&
        (!ry || Math.abs(ry - year) <= 1)
      );
    })
    .slice(0, 5);
  for (const candidate of plausible) {
    const details = await client.movieDetails(candidate.id);
    const alternatives = details.alternative_titles?.titles.map((t) => t.title) ?? [];
    if (isSameFilm(movie, details, alternatives)) return details;
  }
  return null;
}

export async function importCatalog(
  env: Record<string, string | undefined>,
  now = new Date(),
): Promise<CatalogSnapshot> {
  const research = loadResearch();
  const [overpass, tmdb] = await Promise.all([
    loadOverpass(),
    loadTmdb(research, env[TMDB_TOKEN_ENV]),
  ]);
  return buildSnapshot({ research, overpass, tmdb, importedAt: now });
}

// CLI entry point: `pnpm catalog:import`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importCatalog(process.env)
    .then((snapshot) => {
      const { cinemas, films } = snapshot.sources;
      if (cinemas.fetchError && !process.argv.includes('--allow-approximate')) {
        // Do not replace good OSM positions with approximate ones because of a network hiccup.
        console.error(
          `Overpass failed (${cinemas.fetchError}); snapshot not written. ` +
            'Retry later, or pass --allow-approximate to write research positions.',
        );
        process.exitCode = 1;
        return;
      }
      const path = writeJson(SNAPSHOT_FILE, snapshot);
      console.log(`Wrote ${path}`);
      console.log(
        `Cinemas: ${snapshot.cinemas.length} (${cinemas.matched} matched on OpenStreetMap` +
          `${cinemas.unmatched.length ? `; approximate: ${cinemas.unmatched.join(', ')}` : ''})`,
      );
      console.log(`Films: ${snapshot.films.length} (${films.reason})`);
      if (films.used && films.unmatchedFilms.length) {
        console.log(`Not found on TMDB (researched data kept): ${films.unmatchedFilms.join(', ')}`);
      }
    })
    .catch((error: unknown) => {
      console.error('Catalog import failed:', error);
      process.exitCode = 1;
    });
}
