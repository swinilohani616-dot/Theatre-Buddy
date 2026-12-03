import { describe, expect, it, vi } from 'vitest';
import { CATALOG_USER_AGENT } from './http.js';
import { BENGALURU_BBOX, cinemaQuery, fetchCinemas, OVERPASS_ENDPOINT } from './overpass-client.js';

const body = {
  osm3s: { timestamp_osm_base: '2026-12-03T19:19:37Z', copyright: 'ODbL' },
  elements: [
    {
      type: 'node',
      id: 1459472858,
      lat: 12.9346877,
      lon: 77.6116748,
      tags: {
        amenity: 'cinema',
        name: 'PVR',
        brand: 'PVR Cinemas',
        screen: '12',
        'addr:housename': 'Forum Mall',
        'addr:street': 'Hosur Road',
      },
    },
    {
      type: 'way',
      id: 405141217,
      center: { lat: 12.974767, lon: 77.5763 },
      tags: { amenity: 'cinema', name: 'Santosh Theater', screen: 'many' },
    },
    { type: 'relation', id: 9, tags: { amenity: 'cinema', name: 'No position' } },
  ],
};

const reply = (status: number, json: unknown) =>
  Promise.resolve(new Response(JSON.stringify(json), { status }));

describe('Overpass client', () => {
  it('POSTs the cinema query with a generic User-Agent and parses nodes and ways', async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => reply(200, body));
    const result = await fetchCinemas(BENGALURU_BBOX, { fetch: fetchMock });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(OVERPASS_ENDPOINT);
    expect(init!.method).toBe('POST');
    const headers = init!.headers as Record<string, string>;
    expect(headers['User-Agent']).toBe(CATALOG_USER_AGENT);
    expect(headers['User-Agent']).not.toMatch(/@|mailto/);
    expect(new URLSearchParams(init!.body as string).get('data')).toBe(cinemaQuery(BENGALURU_BBOX));
    expect(init!.signal).toBeInstanceOf(AbortSignal);

    expect(result.osmBaseTimestamp).toBe('2026-12-03T19:19:37Z');
    expect(result.cinemas).toHaveLength(2); // the relation without a position is skipped
    expect(result.cinemas[0]).toMatchObject({
      osmType: 'node',
      osmId: 1459472858,
      name: 'PVR',
      brand: 'PVR Cinemas',
      screens: 12,
      address: { housename: 'Forum Mall', street: 'Hosur Road' },
    });
    expect(result.cinemas[1]).toMatchObject({
      osmType: 'way',
      lat: 12.974767,
      lon: 77.5763,
      screens: null, // "many" is not a number
      brand: null,
    });
  });

  it('builds a bounding-box query that returns way centres', () => {
    expect(cinemaQuery([1, 2, 3, 4])).toBe(
      '[out:json][timeout:60];nwr["amenity"="cinema"](1,2,3,4);out center tags;',
    );
  });

  it('reports HTTP errors, network failures and unexpected bodies', async () => {
    await expect(fetchCinemas(BENGALURU_BBOX, { fetch: () => reply(502, {}) })).rejects.toThrow(
      /502/,
    );
    await expect(
      fetchCinemas(BENGALURU_BBOX, { fetch: () => Promise.reject(new TypeError('offline')) }),
    ).rejects.toThrow(/offline/);
    await expect(
      fetchCinemas(BENGALURU_BBOX, { fetch: () => reply(200, { elements: 'nope' }) }),
    ).rejects.toThrow(/Unexpected response/);
  });
});
