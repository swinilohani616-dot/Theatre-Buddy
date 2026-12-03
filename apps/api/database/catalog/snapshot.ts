/**
 * The committed catalog snapshot (seeds/bengaluru-catalog.json) written by `pnpm catalog:import`.
 * The seed reads only this file, so seeding and tests stay deterministic and offline.
 */
import { AMENITIES, SHOW_FORMATS } from '@theatre-buddy/contracts';
import { z } from 'zod';
import { readJson, SNAPSHOT_FILE } from './files.js';

export const SNAPSHOT_SCHEMA_VERSION = 1;

const osmMatchSchema = z.object({
  type: z.enum(['node', 'way', 'relation']),
  id: z.number().int(),
  url: z.string(),
  name: z.string().nullable(),
  /** Distance from the researched (approximate) position to the OSM feature. */
  distanceFromResearchM: z.number().int(),
  screens: z.number().int().nullable(),
  address: z.record(z.string(), z.string()),
});

export const snapshotCinemaSchema = z.object({
  /** Research id; the seed keys halls, layouts and prices by it. */
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  operator: z.string(),
  kind: z.string(),
  addressLine1: z.string(),
  addressSource: z.string(),
  postalCode: z.string(),
  postalCodeSource: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  coordinates: z.object({
    source: z.enum(['openstreetmap', 'research']),
    approximate: z.boolean(),
  }),
  osm: osmMatchSchema.nullable(),
  /** Screens in the whole complex (OSM `screen` tag when mapped, else research). */
  screenCount: z.number().int().nullable(),
  screenCountSource: z.string().nullable(),
  amenities: z.array(z.enum(AMENITIES)),
  otherAmenities: z.array(z.string()),
  notes: z.array(z.string()),
  sources: z.array(z.string()),
});
export type SnapshotCinema = z.infer<typeof snapshotCinemaSchema>;

export const snapshotFilmSchema = z.object({
  slug: z.string(),
  title: z.string(),
  /** Original / primary language (an event has one language). */
  language: z.string(),
  /** All language versions released, per the listing. */
  languages: z.array(z.string()),
  durationMinutes: z.number().int().min(1).max(600),
  certification: z.string().max(10),
  genres: z.array(z.string()),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  director: z.string().nullable(),
  cast: z.array(z.string()),
  synopsis: z.string(),
  /** Formats as booking sites list them, e.g. "IMAX 3D", "4DX-2D", "P[XL] 3D". */
  formats: z.array(z.string()),
  /** Those formats mapped to the platform's show formats. */
  showFormats: z.array(z.enum(SHOW_FORMATS)).min(1),
  posterUrl: z.string().url().nullable(),
  tmdbId: z.number().int().nullable(),
  /** TMDB's own title, when it differs from the booking-site title (e.g. a subtitle). */
  tmdbTitle: z.string().nullable(),
  source: z.enum(['tmdb', 'research']),
  /** Where each enriched field came from. */
  fieldSources: z.record(z.string(), z.enum(['tmdb', 'research'])),
  sources: z.array(z.string()),
});
export type SnapshotFilm = z.infer<typeof snapshotFilmSchema>;

export const snapshotSchema = z.object({
  schemaVersion: z.literal(SNAPSHOT_SCHEMA_VERSION),
  importedAt: z.string(),
  city: z.object({
    slug: z.string(),
    name: z.string(),
    region: z.string(),
    countryCode: z.string().length(2),
    timezone: z.string(),
  }),
  sources: z.object({
    cinemas: z.object({
      api: z.string(),
      endpoint: z.string(),
      query: z.string(),
      osmBaseTimestamp: z.string().nullable(),
      licence: z.string(),
      attribution: z.string(),
      matched: z.number().int(),
      unmatched: z.array(z.string()),
      fetchError: z.string().nullable(),
    }),
    films: z.object({
      api: z.string(),
      used: z.boolean(),
      reason: z.string(),
      attribution: z.string().nullable(),
      /** Researched films TMDB could not match (they keep researched data, no poster). */
      unmatchedFilms: z.array(z.string()),
    }),
    research: z.object({
      file: z.string(),
      generatedAt: z.string(),
      caveats: z.array(z.string()),
      excludedCinemas: z.array(z.object({ name: z.string(), reason: z.string() })),
    }),
    generated: z.array(z.string()),
  }),
  cinemas: z.array(snapshotCinemaSchema).min(1),
  films: z.array(snapshotFilmSchema).min(1),
});
export type CatalogSnapshot = z.infer<typeof snapshotSchema>;

export function loadSnapshot(): CatalogSnapshot {
  return snapshotSchema.parse(readJson(SNAPSHOT_FILE));
}
