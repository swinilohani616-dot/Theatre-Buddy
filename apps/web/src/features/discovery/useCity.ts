import { useQuery } from '@tanstack/react-query';
import type { City } from '@theatre-buddy/contracts';
import { useCallback, useSyncExternalStore } from 'react';
import { catalogKeys, fetchCities } from '../../api/catalog';
import { deviceTimeZone } from '../../lib/format';

const STORAGE_KEY = 'tb.cityId';
const listeners = new Set<() => void>();

function readStoredCity(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage disabled (private mode)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface CitySelection {
  cities: City[];
  /** The chosen city, or the first available one, or null while loading / if none exist. */
  city: City | null;
  setCityId: (id: string) => void;
  /** Time zone used for "today" and date strips: the city's, else the device's. */
  timeZone: string;
  isLoading: boolean;
}

/** The visitor's city, remembered across visits. Discovery lists are filtered by it. */
export function useCity(): CitySelection {
  const storedId = useSyncExternalStore(subscribe, readStoredCity, () => null);
  const { data: cities = [], isPending } = useQuery({
    queryKey: catalogKeys.cities,
    queryFn: ({ signal }) => fetchCities({ signal }),
    staleTime: 5 * 60_000,
  });

  const setCityId = useCallback((id: string) => {
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // ignore: the choice just won't persist
    }
    for (const listener of listeners) listener();
  }, []);

  const city = cities.find((c) => c.id === storedId) ?? cities[0] ?? null;
  return {
    cities,
    city,
    setCityId,
    timeZone: city?.timezone ?? deviceTimeZone(),
    isLoading: isPending,
  };
}
