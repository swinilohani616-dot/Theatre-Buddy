import { describe, expect, it } from 'vitest';
import {
  buildFilm,
  buildSnapshot,
  isSameFilm,
  matchCinema,
  showFormatsFor,
  streetAddress,
  titleMatches,
} from './build-snapshot.js';
import type { OsmCinema } from './overpass-client.js';
import { loadResearch, type ResearchCinema } from './research.js';
import { loadSnapshot } from './snapshot.js';
import { movieDetailsSchema } from './tmdb-client.js';

const research = loadResearch();
const cinema = (id: string): ResearchCinema => research.cinemas.find((c) => c.id === id)!;
const movie = (id: string) => research.movies.find((m) => m.id === id)!;

function osm(partial: Partial<OsmCinema> & { lat: number; lon: number }): OsmCinema {
  return {
    osmType: 'node',
    osmId: Math.round(partial.lat * 1e6),
    name: null,
    brand: null,
    screens: null,
    address: {},
    tags: {},
    ...partial,
  };
}

describe('cinema matching', () => {
  it('matches a chain cinema by brand and mall name, nearest first', () => {
    const nexus = osm({
      lat: 12.9346877,
      lon: 77.6116748,
      name: 'PVR',
      brand: 'PVR Cinemas',
      address: { housename: 'Forum Mall' },
    });
    const otherPvr = osm({ lat: 12.94, lon: 77.62, name: 'PVR Cinemas', brand: 'PVR Cinemas' });
    const inox = osm({ lat: 12.9347, lon: 77.6114, name: 'INOX', brand: 'INOX Leisure' });
    const match = matchCinema(cinema('pvr-nexus-koramangala'), [inox, otherPvr, nexus]);
    expect(match?.osm).toBe(nexus); // name hit beats a brand-only hit; INOX is never a PVR
    expect(match!.distanceM).toBeLessThan(100);
  });

  it('tolerates spelling variants of independent single screens', () => {
    const kamakya = osm({ lat: 12.9233, lon: 77.5533, name: 'Kamakya Theatre' });
    const neighbour = osm({ lat: 12.9236, lon: 77.5534, name: 'Eeshwari Theatre' });
    expect(matchCinema(cinema('kamakhya-banashankari'), [neighbour, kamakya])?.osm).toBe(kamakya);
  });

  it('ignores cinemas further than 1.5 km away', () => {
    const far = osm({ lat: 12.963, lon: 77.5439, name: 'Santhosh Talkies' }); // ~3.5 km
    expect(matchCinema(cinema('santosh-gandhinagar'), [far])).toBeNull();
  });

  it('strips city and postcode from listing addresses', () => {
    expect(
      streetAddress('3rd Floor, Orion Mall, Malleshwaram West, Bengaluru, Karnataka 560055'),
    ).toBe('3rd Floor, Orion Mall, Malleshwaram West');
  });
});

describe('film matching and enrichment', () => {
  it('maps booking-site formats to show formats', () => {
    expect(showFormatsFor(['2D', '3D', 'IMAX 3D', '4DX-3D', 'ICE 3D', 'P[XL] 3D'])).toEqual([
      '2D',
      '3D',
      'IMAX',
      '4DX',
    ]);
    expect(showFormatsFor(['4DX-2D'])).toEqual(['2D', '4DX']);
  });

  it('matches titles with or without a subtitle', () => {
    expect(titleMatches('Ramayana', 'Ramayana: Rise of a Legend')).toBe(true);
    expect(titleMatches('Mayan: Beyond the Shadows', 'Mayan')).toBe(true);
    // A bare main title matches too; the year check then rules out the 2012 film.
    expect(titleMatches('The Hunger Games: Sunrise on the Reaping', 'The Hunger Games')).toBe(true);
    expect(
      isSameFilm(movie('hunger-games-sotr-2026'), {
        title: 'The Hunger Games',
        original_title: 'The Hunger Games',
        original_language: 'en',
        release_date: '2012-03-12',
      }),
    ).toBe(false);
    expect(titleMatches('Train', 'Trainspotting')).toBe(false);
  });

  it('requires a released language and a release year within one year', () => {
    const ramayana = movie('ramayana-2026');
    const candidate = {
      title: 'Ramayana: Rise of a Legend',
      original_title: 'रामायण',
      original_language: 'hi',
      release_date: '2026-11-05',
    };
    expect(isSameFilm(ramayana, candidate)).toBe(true);
    expect(isSameFilm(ramayana, { ...candidate, original_language: 'fr' })).toBe(false);
    expect(isSameFilm(ramayana, { ...candidate, release_date: '1992-01-01' })).toBe(false);
    expect(
      isSameFilm(ramayana, { ...candidate, title: 'Epic', original_title: 'Epic' }, ['Ramayana']),
    ).toBe(true);
  });

  it('keeps researched data and no poster without TMDB', () => {
    const film = buildFilm(movie('eetha-2026'), null);
    expect(film).toMatchObject({
      source: 'research',
      posterUrl: null,
      tmdbId: null,
      durationMinutes: 172,
    });
    expect(Object.values(film.fieldSources).every((s) => s === 'research')).toBe(true);
  });

  it('takes TMDB fields when present and records where each came from', () => {
    const details = movieDetailsSchema.parse({
      id: 1395627,
      title: 'Vrushakarma',
      original_title: 'Vrushakarma',
      original_language: 'te',
      release_date: '2026-12-04',
      runtime: 174,
      overview: '',
      poster_path: '/v.jpg',
      genres: [{ id: 1, name: 'Mystery' }],
      release_dates: {
        results: [{ iso_3166_1: 'IN', release_dates: [{ certification: 'UA', type: 3 }] }],
      },
      credits: {
        cast: [
          { name: 'B', order: 1 },
          { name: 'A', order: 0 },
        ],
        crew: [{ name: 'D', job: 'Director' }],
      },
    });
    const film = buildFilm(movie('vrushakarma-2026'), details);
    expect(film).toMatchObject({
      source: 'tmdb',
      tmdbId: 1395627,
      durationMinutes: 174,
      genres: ['Mystery'],
      cast: ['A', 'B'],
      director: 'D',
      posterUrl: 'https://image.tmdb.org/t/p/w500/v.jpg',
      // TMDB's bare "UA" is less specific than the listing's "UA16+": the listing wins.
      certification: 'UA16+',
    });
    // No English overview: the researched synopsis stays.
    expect(film.synopsis).toBe(movie('vrushakarma-2026').synopsis);
    expect(film.fieldSources).toMatchObject({
      durationMinutes: 'tmdb',
      posterUrl: 'tmdb',
      certification: 'research',
      synopsis: 'research',
    });
  });
});

describe('snapshot', () => {
  it('falls back to approximate research positions when Overpass fails', () => {
    const snapshot = buildSnapshot({
      research,
      overpass: { ok: false, error: '502' },
      tmdb: { used: false, reason: 'TMDB_API_READ_TOKEN not set' },
      importedAt: new Date('2026-12-04T00:00:00Z'),
    });
    expect(snapshot.cinemas.every((c) => c.coordinates.approximate && !c.osm)).toBe(true);
    expect(snapshot.sources.cinemas.unmatched).toHaveLength(research.cinemas.length);
    expect(snapshot.films.every((f) => f.posterUrl === null)).toBe(true);
    expect(snapshot.sources.films.attribution).toBeNull();
  });

  it('the committed snapshot is valid, Bengaluru-only and attributed', () => {
    const snapshot = loadSnapshot();
    expect(snapshot.city.name).toBe('Bengaluru');
    expect(snapshot.cinemas).toHaveLength(10);
    expect(snapshot.films).toHaveLength(13);
    expect(snapshot.sources.cinemas.attribution).toBe('© OpenStreetMap contributors');
    for (const film of snapshot.films) {
      if (film.posterUrl)
        expect(film.posterUrl).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w500\//);
    }
    if (snapshot.films.some((f) => f.source === 'tmdb')) {
      expect(snapshot.sources.films.attribution).toMatch(/not endorsed or certified by TMDB/);
    }
    // Positions are inside Bengaluru.
    for (const c of snapshot.cinemas) {
      expect(c.latitude).toBeGreaterThan(12.8);
      expect(c.latitude).toBeLessThan(13.2);
    }
  });
});
