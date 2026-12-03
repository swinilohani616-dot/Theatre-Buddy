/**
 * Pure assembly of the catalog snapshot from the research file and whatever the APIs returned.
 * No I/O here, so the matching rules are unit-tested with fixed inputs.
 */
import { AMENITIES, slugify, type Amenity, type ShowFormat } from '@theatre-buddy/contracts';
import {
  cinemaQuery,
  BENGALURU_BBOX,
  OVERPASS_ENDPOINT,
  type OsmCinema,
} from './overpass-client.js';
import { citedUrls, type Research, type ResearchCinema, type ResearchMovie } from './research.js';
import {
  SNAPSHOT_SCHEMA_VERSION,
  snapshotSchema,
  type CatalogSnapshot,
  type SnapshotCinema,
  type SnapshotFilm,
} from './snapshot.js';
import {
  indianCertification,
  languageName,
  normaliseCertification,
  posterUrl,
  TMDB_ATTRIBUTION,
  type TmdbMovieDetails,
} from './tmdb-client.js';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
/** OSM features further than this from the researched position are not considered. */
export const MAX_MATCH_DISTANCE_M = 1500;

// ---------------------------------------------------------------------------
// Cinemas: research ↔ OpenStreetMap
// ---------------------------------------------------------------------------

export function distanceM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

const STOP_WORDS = new Set([
  'the', 'cinema', 'cinemas', 'theatre', 'theater', 'talkies', 'mall', 'road', 'bengaluru',
  'bangalore', 'formerly', 'and', 'of', 'a', 'c', '4k', '3d', 'dolby', 'atmos', 'leisure', 'main',
]); // prettier-ignore

export function tokens(value: string): string[] {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/** Edit distance, for spelling variants such as "Kamakhya" / "Kamakya". */
export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && editDistance(a, b) <= 1;
}

const BRANDS = ['pvr', 'inox', 'cinepolis'];

export interface CinemaMatch {
  osm: OsmCinema;
  distanceM: number;
}

/**
 * Picks the OSM cinema for a researched one: within 1.5 km, and either the same chain
 * (PVR / INOX / Cinépolis) or a shared distinctive name token (mall, area or theatre name).
 * Name matches outrank chain-only matches; ties go to the nearest feature.
 */
export function matchCinema(cinema: ResearchCinema, candidates: OsmCinema[]): CinemaMatch | null {
  const position = { lat: cinema.lat, lon: cinema.lng };
  const researchTokens = tokens(`${cinema.name} ${cinema.area}`);
  const brand = BRANDS.find((b) => researchTokens.includes(b));
  const distinctive = researchTokens.filter((t) => !BRANDS.includes(t));

  let best: (CinemaMatch & { score: number }) | null = null;
  for (const osm of candidates) {
    const distance = distanceM(position, osm);
    if (distance > MAX_MATCH_DISTANCE_M) continue;
    const osmText = [
      osm.name,
      osm.brand,
      osm.tags.short_name,
      osm.tags.branch,
      osm.address.housename,
      osm.address.place,
    ]
      .filter(Boolean)
      .join(' ');
    const osmTokens = tokens(osmText);
    const sameBrand = brand !== undefined && osmTokens.includes(brand);
    const otherBrand = BRANDS.some((b) => b !== brand && osmTokens.includes(b));
    if (otherBrand && !sameBrand) continue;
    const nameHit = distinctive.some((t) => osmTokens.some((o) => tokensMatch(t, o)));
    if (!sameBrand && !nameHit) continue;
    const score = (nameHit ? 2 : 0) + (sameBrand ? 1 : 0);
    if (!best || score > best.score || (score === best.score && distance < best.distanceM)) {
      best = { osm, distanceM: distance, score };
    }
  }
  return best && { osm: best.osm, distanceM: best.distanceM };
}

/** "…, Koramangala, Bengaluru, Karnataka 560095" → "…, Koramangala". */
export function streetAddress(address: string): string {
  return address.replace(/,\s*(Bengaluru|Bangalore)\b.*$/i, '').trim();
}

function osmUrl(osm: OsmCinema): string {
  return `https://www.openstreetmap.org/${osm.osmType}/${osm.osmId}`;
}

export function buildCinema(cinema: ResearchCinema, match: CinemaMatch | null): SnapshotCinema {
  const osm = match?.osm ?? null;
  const notes: string[] = [];
  const osmPostcode = osm?.address.postcode ?? null;
  if (osmPostcode && osmPostcode !== cinema.postalCode) {
    notes.push(
      `OSM tags postcode ${osmPostcode}; the booking-site listing says ${cinema.postalCode} (kept).`,
    );
  }
  if (osm?.screens && cinema.totalScreens && osm.screens !== cinema.totalScreens) {
    notes.push(
      `OSM tags ${osm.screens} screens; research found ${cinema.totalScreens} (OSM value shown).`,
    );
  }
  const screenCount = osm?.screens ?? cinema.totalScreens ?? null;
  return {
    id: cinema.id,
    // The research id doubles as a short, stable URL slug (e.g. pvr-nexus-koramangala).
    slug: cinema.id,
    name: cinema.name,
    operator: cinema.operator,
    kind: cinema.type,
    // OSM addr:* tags are sparse for these cinemas (most have none, Forum's is pre-renaming),
    // so the booking-site address is displayed and OSM's is kept for comparison.
    addressLine1: streetAddress(cinema.address),
    addressSource: 'research (District cinema listing)',
    postalCode: cinema.postalCode || osmPostcode || '',
    postalCodeSource: cinema.postalCode ? 'research (District cinema listing)' : 'openstreetmap',
    latitude: osm ? round6(osm.lat) : cinema.lat,
    longitude: osm ? round6(osm.lon) : cinema.lng,
    coordinates: osm
      ? { source: 'openstreetmap', approximate: false }
      : { source: 'research', approximate: true },
    osm: osm && {
      type: osm.osmType,
      id: osm.osmId,
      url: osmUrl(osm),
      name: osm.name,
      distanceFromResearchM: Math.round(match!.distanceM),
      screens: osm.screens,
      address: osm.address,
    },
    screenCount,
    screenCountSource: osm?.screens ? 'openstreetmap' : cinema.totalScreens ? 'research' : null,
    amenities: cinema.amenities.filter((a): a is Amenity =>
      (AMENITIES as readonly string[]).includes(a),
    ),
    otherAmenities: cinema.otherAmenities,
    notes,
    sources: [...citedUrls(cinema.provenance), ...(osm ? [osmUrl(osm)] : [])].sort(),
  };
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

// ---------------------------------------------------------------------------
// Films: research ↔ TMDB
// ---------------------------------------------------------------------------

/** Booking-site format labels → platform show formats (ICE / P[XL] / LUXE are 2D or 3D shows in a premium hall). */
export function showFormatsFor(formats: string[]): ShowFormat[] {
  const result = new Set<ShowFormat>();
  for (const raw of formats) {
    const f = raw.toUpperCase();
    if (f.includes('IMAX')) result.add('IMAX');
    else if (f.includes('4DX')) result.add('4DX');
    else if (f.includes('3D')) result.add('3D');
    else result.add('2D');
  }
  // Every 3D release also plays in 2D; premium-only lists still need a 2D fallback.
  result.add('2D');
  const order: ShowFormat[] = ['2D', '3D', 'IMAX', '4DX'];
  return order.filter((f) => result.has(f));
}

export function normaliseTitle(title: string): string {
  return tokens(title.replace(/^the\s+/i, '')).join(' ');
}

/** "Ramayana: Rise of a Legend" → "Ramayana" (main title before a subtitle separator). */
export function mainTitle(title: string): string {
  return normaliseTitle(title.split(/\s*[:\u2013\u2014]\s+|\s+-\s+/)[0]!);
}

/** True when a TMDB title (or alternative title) names the researched film. */
export function titleMatches(researched: string, candidate: string): boolean {
  const wanted = normaliseTitle(researched);
  const title = normaliseTitle(candidate);
  // Either side may carry a subtitle the other lacks ("Ramayana: Rise of a Legend").
  return title === wanted || mainTitle(candidate) === wanted || title === mainTitle(researched);
}

export interface FilmCandidate {
  title: string;
  original_title: string;
  original_language: string;
  release_date: string;
}

/**
 * Whether a TMDB title is the researched film: one of its titles (or `extraTitles`, e.g.
 * alternative titles) matches, its original language is one the film was released in, and it
 * came out within a year of the researched release date.
 */
export function isSameFilm(
  movie: ResearchMovie,
  candidate: FilmCandidate,
  extraTitles: string[] = [],
): boolean {
  const titles = [candidate.title, candidate.original_title, ...extraTitles];
  if (!titles.some((t) => titleMatches(movie.title, t))) return false;
  const language = languageName(candidate.original_language);
  if (!movie.languages.includes(language)) return false;
  const year = Number(movie.releaseDate.slice(0, 4));
  const candidateYear = Number(candidate.release_date.slice(0, 4));
  return !candidateYear || Math.abs(candidateYear - year) <= 1;
}

/** First candidate that is the researched film by its main titles. */
export function matchFilm<T extends FilmCandidate>(
  movie: ResearchMovie,
  candidates: T[],
): T | null {
  return candidates.find((candidate) => isSameFilm(movie, candidate)) ?? null;
}

export function filmSlug(movie: ResearchMovie): string {
  return slugify(`${movie.title} ${movie.releaseDate.slice(0, 4)}`);
}

const RESEARCH_FIELDS = [
  'language',
  'durationMinutes',
  'certification',
  'genres',
  'director',
  'cast',
  'synopsis',
  'posterUrl',
] as const;

export function buildFilm(movie: ResearchMovie, tmdb: TmdbMovieDetails | null): SnapshotFilm {
  const base: SnapshotFilm = {
    slug: filmSlug(movie),
    // The title as Bengaluru booking sites list it (TMDB may add a subtitle).
    title: movie.title,
    language: movie.languages[0]!,
    languages: movie.languages,
    durationMinutes: movie.runtimeMin,
    certification: normaliseCertification(movie.certificate),
    genres: movie.genres,
    releaseDate: movie.releaseDate,
    director: movie.director ?? null,
    cast: movie.cast,
    // Written in our own words from the listing's plot outline.
    synopsis: movie.synopsis,
    formats: movie.formats,
    showFormats: showFormatsFor(movie.formats),
    posterUrl: null,
    tmdbId: null,
    tmdbTitle: null,
    source: 'research',
    fieldSources: Object.fromEntries(RESEARCH_FIELDS.map((f) => [f, 'research'])),
    sources: [...citedUrls(movie.provenance)].sort(),
  };
  if (!tmdb) return base;

  const fieldSources: Record<string, 'tmdb' | 'research'> = { ...base.fieldSources };
  /** TMDB's value when it has one, recording where each field came from. */
  function pick<K extends (typeof RESEARCH_FIELDS)[number]>(
    field: K,
    value: SnapshotFilm[K] | null | undefined,
    usable: boolean,
  ): SnapshotFilm[K] {
    if (usable && value !== null && value !== undefined) {
      fieldSources[field] = 'tmdb';
      return value;
    }
    return base[field];
  }
  const director = tmdb.credits?.crew.find((c) => c.job === 'Director')?.name;
  const cast = [...(tmdb.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .slice(0, 4)
    .map((c) => c.name);
  const tmdbCertification = indianCertification(tmdb);
  // TMDB sometimes has only the older, less specific rating ("UA" where the listing says
  // "UA16+"); keep the more specific researched one then.
  const certification =
    tmdbCertification &&
    base.certification.startsWith(tmdbCertification) &&
    base.certification !== tmdbCertification
      ? null
      : tmdbCertification;
  const tmdbLanguage = languageName(tmdb.original_language);

  const film: SnapshotFilm = {
    ...base,
    language: pick('language', tmdbLanguage, movie.languages.includes(tmdbLanguage)),
    durationMinutes: pick('durationMinutes', tmdb.runtime, (tmdb.runtime ?? 0) > 0),
    certification: pick('certification', certification, certification !== null),
    genres: pick(
      'genres',
      tmdb.genres.map((g) => g.name),
      tmdb.genres.length > 0,
    ),
    director: pick('director', director, Boolean(director)),
    cast: pick('cast', cast, cast.length > 0),
    // TMDB's English overview when it has one; otherwise the researched synopsis.
    synopsis: pick('synopsis', tmdb.overview.trim(), tmdb.overview.trim().length > 0),
    posterUrl: pick('posterUrl', posterUrl(tmdb.poster_path), tmdb.poster_path !== null),
    tmdbId: tmdb.id,
    tmdbTitle: tmdb.title,
    source: 'tmdb',
    sources: [...base.sources, `https://www.themoviedb.org/movie/${tmdb.id}`].sort(),
  };
  return { ...film, fieldSources };
}

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

export type OverpassOutcome =
  { ok: true; osmBaseTimestamp: string; cinemas: OsmCinema[] } | { ok: false; error: string };

export type TmdbOutcome =
  | { used: true; details: Map<string, TmdbMovieDetails>; unmatched: string[] }
  | { used: false; reason: string };

export function buildSnapshot(input: {
  research: Research;
  overpass: OverpassOutcome;
  tmdb: TmdbOutcome;
  importedAt: Date;
}): CatalogSnapshot {
  const { research, overpass, tmdb } = input;
  const osmCinemas = overpass.ok ? overpass.cinemas : [];
  const cinemas = research.cinemas.map((c) => buildCinema(c, matchCinema(c, osmCinemas)));
  const films = research.movies
    .filter((m) => m.status === 'confirmed')
    .map((m) => buildFilm(m, tmdb.used ? (tmdb.details.get(m.id) ?? null) : null));

  return snapshotSchema.parse({
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    importedAt: input.importedAt.toISOString(),
    city: {
      slug: 'bengaluru',
      name: research.city.name,
      region: research.city.state,
      countryCode: 'IN',
      timezone: research.city.timezone,
    },
    sources: {
      cinemas: {
        api: 'OpenStreetMap Overpass API',
        endpoint: OVERPASS_ENDPOINT,
        query: cinemaQuery(BENGALURU_BBOX),
        osmBaseTimestamp: overpass.ok ? overpass.osmBaseTimestamp : null,
        licence: 'ODbL 1.0 (https://www.openstreetmap.org/copyright)',
        attribution: OSM_ATTRIBUTION,
        matched: cinemas.filter((c) => c.osm).length,
        unmatched: cinemas.filter((c) => !c.osm).map((c) => c.name),
        fetchError: overpass.ok ? null : overpass.error,
      },
      films: tmdb.used
        ? {
            api: 'TMDB API v3 (movie/now_playing?region=IN, search/movie, movie/{id})',
            used: true,
            reason: `${tmdb.details.size} of ${films.length} researched films matched on TMDB`,
            attribution: TMDB_ATTRIBUTION,
            unmatchedFilms: tmdb.unmatched,
          }
        : {
            api: 'TMDB API v3 (movie/now_playing?region=IN, search/movie, movie/{id})',
            used: false,
            reason: tmdb.reason,
            attribution: null,
            unmatchedFilms: films.map((f) => f.title),
          },
      research: {
        file: 'apps/api/database/catalog/bengaluru-research.json',
        generatedAt: research.generatedAt,
        caveats: research.caveats,
        excludedCinemas: research.excludedCinemas.map(({ name, reason }) => ({ name, reason })),
      },
      generated: [
        'Show times: generated by database/seeds/bengaluru-schedule.ts (no public showtime API exists; BookMyShow and District are partner-only and are not scraped).',
        'Seat layouts: built by hand in database/seeds/bengaluru-layouts.ts from researched seat counts, classes and typical hall shapes; most dimensions are assumed.',
        'Per-show prices: researched weekday/weekend bands per seat class plus the rules in database/seeds/bengaluru-pricing.ts.',
      ],
    },
    cinemas,
    films,
  });
}
