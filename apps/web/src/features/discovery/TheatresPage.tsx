import { useQuery } from '@tanstack/react-query';
import { AMENITIES, AMENITY_LABELS, type Amenity } from '@theatre-buddy/contracts';
import { useSearchParams } from 'react-router';
import { catalogKeys, fetchVenues } from '../../api/catalog';
import { Chip } from '../../design-system/Chip';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { TheatreCard } from './components';
import { useCity } from './useCity';

function parseAmenities(value: string | null): Amenity[] {
  if (!value) return [];
  return value.split(',').filter((a): a is Amenity => (AMENITIES as readonly string[]).includes(a));
}

export function TheatresPage() {
  const { city, isLoading: cityLoading } = useCity();
  const [params, setParams] = useSearchParams();
  const amenities = parseAmenities(params.get('amenities'));
  const q = params.get('q') ?? '';

  const filters = { cityId: city?.id, amenities, q: q || undefined };
  const query = useQuery({
    queryKey: catalogKeys.venues(filters),
    queryFn: ({ signal }) => fetchVenues(filters, { signal }),
    enabled: !cityLoading,
  });

  const toggleAmenity = (amenity: Amenity) => {
    const next = amenities.includes(amenity)
      ? amenities.filter((a) => a !== amenity)
      : [...amenities, amenity];
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next.length) copy.set('amenities', next.join(','));
        else copy.delete('amenities');
        return copy;
      },
      { replace: true },
    );
  };

  return (
    <section className="mx-auto w-full max-w-5xl px-6 py-10">
      <title>Theatres – Theatre Buddy</title>
      <h1 className="font-display text-4xl font-extrabold">
        Theatres{city ? ` in ${city.name}` : ''}
      </h1>

      <fieldset className="mt-6">
        <legend className="mb-2 text-sm text-projector-muted">Only show theatres with</legend>
        <div className="flex flex-wrap gap-2">
          {AMENITIES.map((amenity) => (
            <Chip
              key={amenity}
              selected={amenities.includes(amenity)}
              onClick={() => toggleAmenity(amenity)}
            >
              {AMENITY_LABELS[amenity]}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="mt-8">
        {query.isPending ? (
          <div aria-label="Loading theatres" className="space-y-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <EmptyState title="No theatres match these filters">
            Remove a filter to see more theatres.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-4">
            {query.data.items.map((venue) => (
              <li key={venue.id}>
                <TheatreCard venue={venue} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
