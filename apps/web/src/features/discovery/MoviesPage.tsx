import { useQuery } from '@tanstack/react-query';
import { SHOW_FORMATS, type ShowFormat } from '@theatre-buddy/contracts';
import { useSearchParams } from 'react-router';
import { catalogKeys, fetchEvents } from '../../api/catalog';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { relativeDayLabel } from '../../lib/format';
import { PAGE, PosterCard } from './components';
import { DateStrip } from './DateStrip';
import { FilterBar, filterGroup } from './FilterBar';
import { dayPhrase, toggle } from './showtimes';
import { useCity } from './useCity';
import { useDateParam } from './useDateParam';

const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);
const sorted = (values: Iterable<string>) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function MoviesPage() {
  const { city, timeZone, isLoading: cityLoading } = useCity();
  const { date, dates, setDate } = useDateParam(timeZone);
  const [params, setParams] = useSearchParams();
  const languages = list(params.get('language'));
  const genres = list(params.get('genre'));
  const format = SHOW_FORMATS.find((f) => f === params.get('format'));

  // The format filter runs on the server (shows in that format); language and genre filter
  // the loaded list, so their chips always reflect what is actually showing.
  const filters = { cityId: city?.id, date, ...(format && { format }) };
  const query = useQuery({
    queryKey: catalogKeys.events(filters),
    queryFn: ({ signal }) => fetchEvents(filters, { signal }),
    enabled: !cityLoading,
  });

  const setList = (key: string, values: string[]) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (values.length) copy.set(key, values.join(','));
        else copy.delete(key);
        return copy;
      },
      { replace: true },
    );

  const items = query.data?.items ?? [];
  const languageOptions = sorted([...items.map((e) => e.language), ...languages]);
  const genreOptions = sorted([...items.flatMap((e) => e.genres), ...genres]);
  const visible = items.filter(
    (e) =>
      (languages.length === 0 || languages.includes(e.language)) &&
      (genres.length === 0 || e.genres.some((g) => genres.includes(g))),
  );
  const day = relativeDayLabel(date, timeZone);

  const filterBar = (
    <FilterBar
      layout="sidebar"
      onClear={() =>
        setParams(
          (current) => {
            const copy = new URLSearchParams(current);
            for (const key of ['language', 'genre', 'format']) copy.delete(key);
            return copy;
          },
          { replace: true },
        )
      }
      groups={[
        {
          id: 'language',
          label: 'Language',
          options: languageOptions.map((value) => ({ value, label: value })),
          selected: languages,
          onToggle: (value) => setList('language', toggle(languages, value)),
        },
        filterGroup({
          id: 'format',
          label: 'Format',
          options: SHOW_FORMATS.map((value) => ({ value, label: value })),
          selected: format ? [format] : [],
          // One format at a time (the server filters by it).
          onToggle: (value: ShowFormat) => setList('format', value === format ? [] : [value]),
        }),
        {
          id: 'genre',
          label: 'Genre',
          options: genreOptions.map((value) => ({ value, label: value })),
          selected: genres,
          onToggle: (value) => setList('genre', toggle(genres, value)),
        },
      ]}
    />
  );

  return (
    <div className={`${PAGE} py-8 sm:py-10`}>
      <title>Movies – Theatre Buddy</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em] sm:text-6xl">
        Movies{city ? ` in ${city.name}` : ''}
      </h1>
      <div className="mt-5 border-b border-line pb-4">
        <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />
      </div>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <section aria-labelledby="movie-filters" className="lg:sticky lg:top-6 lg:self-start">
          <h2 id="movie-filters" className="sr-only">
            Filters
          </h2>
          {filterBar}
        </section>

        <section aria-labelledby="movie-results">
          <h2 id="movie-results" className="mb-4 text-sm text-ink-muted" aria-live="polite">
            {query.isSuccess
              ? `${visible.length} ${visible.length === 1 ? 'movie' : 'movies'} showing ${dayPhrase(day)}`
              : `Showing ${dayPhrase(day)}`}
          </h2>
          {query.isPending ? (
            <div
              aria-label="Loading movies"
              className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 xl:grid-cols-4"
            >
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-[2/3] w-full" />
              ))}
            </div>
          ) : query.isError ? (
            <QueryError error={query.error} onRetry={() => void query.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState title={`Nothing is showing ${dayPhrase(day)}`}>
              Try another date{format ? ' or another format' : city ? ' or another city' : ''}.
            </EmptyState>
          ) : visible.length === 0 ? (
            <EmptyState title="No movies match these filters">
              Remove a filter to see more movies.
            </EmptyState>
          ) : (
            <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 xl:grid-cols-4">
              {visible.map((event) => (
                <li key={event.id}>
                  <PosterCard event={event} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
