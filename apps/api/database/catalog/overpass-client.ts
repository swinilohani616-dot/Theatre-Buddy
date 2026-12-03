/**
 * OpenStreetMap Overpass API client (free, no key). OSM data is © OpenStreetMap contributors
 * and licensed under the ODbL 1.0: anything shown from it must carry that attribution.
 * https://wiki.openstreetmap.org/wiki/Overpass_API
 */
import { z } from 'zod';
import { fetchJson, type FetchLike } from './http.js';

export const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

/** Bengaluru urban area (south, west, north, east). */
export const BENGALURU_BBOX = [12.8, 77.4, 13.2, 77.85] as const;

const elementSchema = z.object({
  type: z.enum(['node', 'way', 'relation']),
  id: z.number().int(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).default({}),
});

export const overpassResponseSchema = z.object({
  osm3s: z.object({ timestamp_osm_base: z.string(), copyright: z.string().optional() }),
  elements: z.array(elementSchema),
});

export interface OsmCinema {
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  name: string | null;
  brand: string | null;
  lat: number;
  lon: number;
  /** The `screen` tag (number of screens) when mapped. */
  screens: number | null;
  /** Every `addr:*` tag, without the prefix. */
  address: Record<string, string>;
  tags: Record<string, string>;
}

export interface OverpassResult {
  /** OSM database timestamp the answer reflects. */
  osmBaseTimestamp: string;
  cinemas: OsmCinema[];
}

export function cinemaQuery(bbox: readonly [number, number, number, number]): string {
  return `[out:json][timeout:60];nwr["amenity"="cinema"](${bbox.join(',')});out center tags;`;
}

export function parseOverpass(body: z.infer<typeof overpassResponseSchema>): OverpassResult {
  const cinemas: OsmCinema[] = [];
  for (const element of body.elements) {
    const lat = element.lat ?? element.center?.lat;
    const lon = element.lon ?? element.center?.lon;
    if (lat === undefined || lon === undefined) continue; // no position: unusable
    const tags = element.tags;
    const screens = Number.parseInt(tags.screen ?? '', 10);
    const address = Object.fromEntries(
      Object.entries(tags)
        .filter(([key]) => key.startsWith('addr:'))
        .map(([key, value]) => [key.slice('addr:'.length), value]),
    );
    cinemas.push({
      osmType: element.type,
      osmId: element.id,
      name: tags.name ?? tags['name:en'] ?? null,
      brand: tags.brand ?? null,
      lat,
      lon,
      screens: Number.isFinite(screens) && screens > 0 ? screens : null,
      address,
      tags,
    });
  }
  return { osmBaseTimestamp: body.osm3s.timestamp_osm_base, cinemas };
}

export interface OverpassClientOptions {
  fetch?: FetchLike;
  endpoint?: string;
  timeoutMs?: number;
}

/** Every `amenity=cinema` node, way or relation inside the box (ways/relations at their centre). */
export async function fetchCinemas(
  bbox: readonly [number, number, number, number] = BENGALURU_BBOX,
  options: OverpassClientOptions = {},
): Promise<OverpassResult> {
  const body = await fetchJson(
    options.fetch ?? fetch,
    options.endpoint ?? OVERPASS_ENDPOINT,
    overpassResponseSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: cinemaQuery(bbox) }).toString(),
      timeoutMs: options.timeoutMs ?? 90_000,
    },
  );
  return parseOverpass(body);
}
