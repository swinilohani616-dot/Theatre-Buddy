import { useQuery } from '@tanstack/react-query';
import {
  AMENITY_LABELS,
  formatMoney,
  type Amenity,
  type EventSummary,
  type VenueSummary,
} from '@theatre-buddy/contracts';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { catalogKeys, fetchEvents, fetchVenues } from '../../api/catalog';
import { ButtonLink } from '../../design-system/Button';
import { Chip, ChipLink, Tag } from '../../design-system/Chip';
import { Icon } from '../../design-system/Icon';
import { Rail } from '../../design-system/Rail';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { useCity } from '../discovery/useCity';
import { AuditoriumIllustration } from './AuditoriumIllustration';
import { BannerCarousel } from './BannerCarousel';

/** How many films the banner rotates through. */
const BANNER_SIZE = 5;
/** Amenities worth browsing by, in the order they appear as chips. */
const EXPERIENCES: Amenity[] = ['IMAX', 'DOLBY_ATMOS', 'RECLINERS', 'WHEELCHAIR_ACCESS'];

function SectionHeading({
  id,
  title,
  link,
}: {
  id: string;
  title: string;
  link?: { to: string; label: string };
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-line pb-5">
      <h2
        id={id}
        className="font-display text-3xl font-light tracking-[-0.015em] text-balance sm:text-5xl"
      >
        {title}
      </h2>
      {link && (
        <Link
          to={link.to}
          className="group inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm font-ui text-sm text-gold transition-colors duration-200 hover:text-gold-soft"
        >
          {link.label}
          <Icon
            name="chevron-right"
            size={16}
            className="transition-transform duration-300 group-hover:translate-x-0.5"
          />
        </Link>
      )}
    </div>
  );
}

function Section({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      {children}
    </section>
  );
}

/** The banner shows the newest films that have poster art. */
function bannerFilms(events: EventSummary[]): EventSummary[] {
  return events
    .filter((e) => e.posterUrl)
    .toSorted((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''))
    .slice(0, BANNER_SIZE);
}

function PosterTile({ event }: { event: EventSummary }) {
  return (
    <Link to={`/movies/${event.slug}`} className="group flex flex-col gap-3 rounded-sm">
      <div className="relative aspect-[2/3] overflow-hidden rounded-sm bg-sunk ring-1 ring-line transition-[box-shadow,transform] duration-500 ease-[var(--ease-lumina)] group-hover:-translate-y-1 group-hover:shadow-[0_30px_60px_-30px_rgb(197_160_89/0.45)] group-hover:ring-gold/50">
        {event.posterUrl ? (
          <img
            src={event.posterUrl}
            alt=""
            width={400}
            height={600}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-[var(--ease-lumina)] group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full items-end p-3">
            <span className="font-display text-2xl leading-none font-light text-ink-muted">
              {event.title}
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-display text-xl leading-snug text-ink transition-colors duration-200 group-hover:text-gold-soft">
          {event.title}
        </p>
        <p className="font-ui text-xs tracking-[0.03em] text-ink-muted">
          {[event.certification, event.language].filter(Boolean).join(' · ')}
        </p>
      </div>
    </Link>
  );
}

function PosterRowSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex gap-4 overflow-hidden">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="w-36 shrink-0 sm:w-44">
          <Skeleton className="aspect-[2/3] w-full" />
          <Skeleton className="mt-3 h-4 w-3/4" />
          <Skeleton className="mt-2 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

function NowShowing({
  cityName,
  query,
}: {
  cityName: string | null;
  query: ReturnType<typeof useEventsQuery>;
}) {
  const [language, setLanguage] = useState<string | null>(null);
  const events = useMemo(() => query.data?.items ?? [], [query.data]);
  const languages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of events) counts.set(e.language, (counts.get(e.language) ?? 0) + 1);
    return [...counts.entries()].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [events]);
  const shown = language ? events.filter((e) => e.language === language) : events;

  return (
    <Section id="now-showing">
      <SectionHeading
        id="now-showing"
        title={cityName ? `Now showing in ${cityName}` : 'Now showing'}
        link={{ to: '/movies', label: 'All movies' }}
      />
      {query.isPending ? (
        <PosterRowSkeleton label="Loading movies" />
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : events.length === 0 ? (
        <EmptyState title="No movies are on sale here yet">
          Pick another city from the top bar.
        </EmptyState>
      ) : (
        <>
          {languages.length > 1 && (
            <div
              role="group"
              aria-label="Filter by language"
              className="scrollbar-none -mx-4 mb-8 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
            >
              <Chip selected={language === null} onClick={() => setLanguage(null)}>
                All languages
              </Chip>
              {languages.map(([name]) => (
                <Chip
                  key={name}
                  selected={language === name}
                  onClick={() => setLanguage(language === name ? null : name)}
                >
                  {name}
                </Chip>
              ))}
            </div>
          )}
          <Rail
            key={language ?? 'all'}
            label={language ? `${language} movies now showing` : 'Movies now showing'}
            arrowTop="38%"
          >
            {shown.map((event) => (
              <li key={event.id} className="w-36 shrink-0 snap-start sm:w-44 lg:w-48">
                <PosterTile event={event} />
              </li>
            ))}
          </Rail>
        </>
      )}
    </Section>
  );
}

function venueArea(venue: VenueSummary): string {
  // Names read "Chain Site, Area"; the part after the last comma is the neighbourhood.
  const comma = venue.name.lastIndexOf(',');
  return comma > 0 ? venue.name.slice(comma + 1).trim() : venue.address.line1;
}

function venueTitle(venue: VenueSummary): string {
  const comma = venue.name.lastIndexOf(',');
  return comma > 0 ? venue.name.slice(0, comma).trim() : venue.name;
}

function CinemaTile({ venue }: { venue: VenueSummary }) {
  const formats = [...new Set(venue.halls.flatMap((h) => h.formats))];
  const screens = venue.halls.length;
  return (
    <Link
      to={`/theatres/${venue.slug}`}
      className="group flex h-full flex-col gap-4 rounded-lg border border-line bg-paper p-6 transition-colors duration-300 hover:border-gold/60"
    >
      <div>
        <p className="font-display text-2xl leading-tight text-ink transition-colors duration-200 group-hover:text-gold-soft">
          {venueTitle(venue)}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-muted">
          <Icon name="pin" size={14} />
          {venueArea(venue)}
        </p>
      </div>
      {formats.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Formats">
          {formats.map((f) => (
            <li key={f}>
              <Tag>{f}</Tag>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto flex items-baseline justify-between gap-2 border-t border-line pt-4 font-ui text-sm text-ink-muted">
        <span>
          {screens} {screens === 1 ? 'screen' : 'screens'}
        </span>
        {venue.priceFrom && (
          <span className="tabular text-gold-soft">From {formatMoney(venue.priceFrom)}</span>
        )}
      </p>
    </Link>
  );
}

function Cinemas({
  cityId,
  cityLoading,
  cityName,
}: {
  cityId: string | undefined;
  cityLoading: boolean;
  cityName: string | null;
}) {
  const filters = { cityId };
  const query = useQuery({
    queryKey: catalogKeys.venues(filters),
    queryFn: ({ signal }) => fetchVenues(filters, { signal }),
    enabled: !cityLoading,
  });
  const venues = query.data?.items ?? [];
  const experiences = EXPERIENCES.filter((a) => venues.some((v) => v.amenities.includes(a)));

  return (
    <Section id="cinemas">
      <SectionHeading
        id="cinemas"
        title={cityName ? `Cinemas in ${cityName}` : 'Cinemas'}
        link={{ to: '/theatres', label: 'All cinemas' }}
      />
      {query.isPending ? (
        <div role="status" aria-label="Loading cinemas" className="flex gap-4 overflow-hidden">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-40 w-72 shrink-0" />
          ))}
        </div>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : venues.length === 0 ? (
        <EmptyState title="No cinemas here yet">Pick another city from the top bar.</EmptyState>
      ) : (
        <>
          {experiences.length > 0 && (
            <nav
              aria-label="Find cinemas by experience"
              className="scrollbar-none -mx-4 mb-8 overflow-x-auto px-4 sm:mx-0 sm:px-0"
            >
              <ul className="flex gap-2 sm:flex-wrap">
                {experiences.map((a) => (
                  <li key={a}>
                    <ChipLink to={`/theatres?amenities=${a}`}>{AMENITY_LABELS[a]}</ChipLink>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <Rail label={`Cinemas${cityName ? ` in ${cityName}` : ''}`}>
            {venues.map((venue) => (
              <li key={venue.id} className="w-72 shrink-0 snap-start sm:w-80">
                <CinemaTile venue={venue} />
              </li>
            ))}
          </Rail>
        </>
      )}
    </Section>
  );
}

/** The product's promise, told on a piece of the black stage. */
function StageTeaser() {
  return (
    <Section id="how-it-works">
      <div className="focus-on-dark grain grid overflow-hidden rounded-lg border border-line bg-stage text-bone lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col justify-center gap-8 p-8 sm:p-14">
          <h2
            id="how-it-works"
            className="font-display text-4xl leading-[1.02] font-light tracking-[-0.02em] text-balance sm:text-6xl"
          >
            See the screen from your seat before you book.
          </h2>
          <ol className="flex flex-col gap-5 text-bone-muted">
            {[
              ['Pick a show', 'by film, cinema, date and time.'],
              ['Find seats together', 'for your whole group, side by side where the room allows.'],
              ['Look from any seat in 3D', 'and hold the seats while you pay.'],
            ].map(([lead, rest], i) => (
              <li
                key={lead}
                className="flex gap-5 border-t border-stage-line pt-5 first:border-t-0 first:pt-0"
              >
                <span className="tabular font-display text-3xl leading-none font-light text-gold">
                  {i + 1}
                </span>
                <span>
                  <span className="font-ui font-medium text-bone">{lead}</span> {rest}
                </span>
              </li>
            ))}
          </ol>
          <div>
            <ButtonLink to="/movies">Browse movies</ButtonLink>
          </div>
        </div>
        <div className="flex items-center justify-center border-t border-stage-line bg-[radial-gradient(ellipse_at_top,rgb(197_160_89/0.08),transparent_70%)] px-6 py-12 lg:border-t-0 lg:border-l">
          <AuditoriumIllustration className="w-full max-w-xl" />
        </div>
      </div>
    </Section>
  );
}

function useEventsQuery(cityId: string | undefined, cityLoading: boolean) {
  const filters = { cityId };
  return useQuery({
    queryKey: catalogKeys.events(filters),
    queryFn: ({ signal }) => fetchEvents(filters, { signal }),
    enabled: !cityLoading,
  });
}

/**
 * Home: a banner of films now showing, the poster row with language filters, the cinemas in
 * the visitor's city, and how seat preview works. Each section loads and fails on its own.
 */
export function HomePage() {
  const { city, isLoading: cityLoading } = useCity();
  const cityName = city?.name ?? null;
  const events = useEventsQuery(city?.id, cityLoading);
  const banner = useMemo(() => bannerFilms(events.data?.items ?? []), [events.data]);

  return (
    <div className="flex flex-col gap-20 pb-4 sm:gap-28">
      <title>Theatre Buddy – Find your seat. Feel your view. Enjoy the show.</title>
      <h1 className="sr-only">
        {cityName ? `Movies and cinemas in ${cityName}` : 'Movies and cinemas'}
      </h1>
      {/* The hero runs edge to edge; its content aligns with the page grid. */}
      <div className="w-full">
        {events.isPending ? (
          <Skeleton className="h-[34rem] w-full rounded-none lg:h-[40rem]" />
        ) : banner.length > 0 ? (
          <BannerCarousel events={banner} />
        ) : null}
      </div>
      <NowShowing cityName={cityName} query={events} />
      <Cinemas cityId={city?.id} cityLoading={cityLoading} cityName={cityName} />
      <StageTeaser />
    </div>
  );
}
