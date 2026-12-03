/**
 * Desk research on Bengaluru cinemas and films (bengaluru-research.json, 4 Dec 2026).
 * Every field carries provenance: `sourced` (with the URL it was read from) or `assumed`.
 * Only the fields the importer uses are validated; the rest passes through untouched.
 */
import { z } from 'zod';
import { readJson, RESEARCH_FILE } from './files.js';

const provenanceSchema = z.record(z.string(), z.unknown());

const priceSchema = z.object({ weekday: z.number(), weekend: z.number() });

export const researchScreenSchema = z.object({
  name: z.string(),
  formats: z.array(z.string()),
  seatCount: z.number().nullable(),
  seatClasses: z.array(z.object({ name: z.string(), priceINR: priceSchema })),
  provenance: provenanceSchema,
});

export const researchCinemaSchema = z.object({
  id: z.string(),
  name: z.string(),
  operator: z.string(),
  type: z.string(),
  address: z.string(),
  area: z.string(),
  postalCode: z.string(),
  lat: z.number(),
  lng: z.number(),
  amenities: z.array(z.string()),
  otherAmenities: z.array(z.string()).default([]),
  totalScreens: z.number().nullable().optional(),
  totalSeats: z.number().nullable().optional(),
  screens: z.array(researchScreenSchema),
  provenance: provenanceSchema,
});
export type ResearchCinema = z.infer<typeof researchCinemaSchema>;

export const researchMovieSchema = z.object({
  id: z.string(),
  title: z.string(),
  languages: z.array(z.string()).min(1),
  runtimeMin: z.number().int().positive(),
  certificate: z.string(),
  genres: z.array(z.string()),
  releaseDate: z.string(),
  director: z.string().optional(),
  cast: z.array(z.string()).default([]),
  formats: z.array(z.string()),
  synopsis: z.string(),
  status: z.string(),
  provenance: provenanceSchema,
});
export type ResearchMovie = z.infer<typeof researchMovieSchema>;

export const researchSchema = z.object({
  generatedAt: z.string(),
  city: z.object({ name: z.string(), state: z.string(), timezone: z.string() }),
  cinemas: z.array(researchCinemaSchema),
  movies: z.array(researchMovieSchema),
  pricing: z.record(z.string(), z.unknown()),
  caveats: z.array(z.string()),
  excludedCinemas: z.array(z.object({ name: z.string(), reason: z.string(), source: z.string() })),
});
export type Research = z.infer<typeof researchSchema>;

export function loadResearch(): Research {
  return researchSchema.parse(readJson(RESEARCH_FILE));
}

/** Every distinct source URL cited anywhere in a provenance block. */
export function citedUrls(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    if (/^https?:\/\//.test(value)) into.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) citedUrls(item, into);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) citedUrls(item, into);
  }
  return into;
}
