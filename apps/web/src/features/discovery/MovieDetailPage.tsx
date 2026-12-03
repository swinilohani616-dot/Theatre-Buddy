import { useQuery } from '@tanstack/react-query';
import type { EventDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { catalogKeys, fetchEvent } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Skeleton } from '../../design-system/Skeleton';
import { QueryError } from '../../design-system/States';
import { formatDuration } from '../../lib/format';
import { Certificate, PAGE } from './components';
import { FormatChooser } from './FormatChooser';
import { showtimesPath } from './showtimes';

/** Primary action: ink text on signal (never white on signal), 48px tall. */
export const BOOK_BUTTON =
  'inline-flex min-h-12 items-center justify-center rounded-md bg-signal px-8 text-base font-semibold text-ink ' +
  'transition-colors duration-[120ms] hover:bg-signal-deep active:bg-signal-deep';

function releaseLabel(date: string | null): string | null {
  if (!date) return null;
  const d = new Date(`${date}T00:00:00Z`);
  const text = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
  return d.getTime() > Date.now() ? `Releases ${text}` : `Released ${text}`;
}

/**
 * The film page (`/movies/:slug`). The show times live at `/movies/:slug/shows`; older links
 * (`?view=shows`, or `?date=` from when the film page listed show times) are sent there.
 */
export function MovieDetailPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const view = params.get('view');
  const legacyDate = params.get('date');

  // Older links: `?view=shows…` and `?date=…` now live at /movies/:slug/shows.
  if (view === 'shows' || legacyDate) {
    const rest = new URLSearchParams(params);
    rest.delete('view');
    const query = rest.toString();
    return (
      <Navigate
        replace
        to={`/movies/${encodeURIComponent(slug)}/shows${query ? `?${query}` : ''}`}
      />
    );
  }
  return <FilmPage slug={slug} />;
}

function FilmPage({ slug }: { slug: string }) {
  const event = useQuery({
    queryKey: catalogKeys.event(slug),
    queryFn: ({ signal }) => fetchEvent(slug, { signal }),
  });

  if (event.isError && event.error instanceof ApiError && event.error.status === 404)
    return <NotFoundPage />;

  if (event.isPending)
    return (
      <div aria-label="Loading movie" className="bg-ink">
        <div className={`${PAGE} flex gap-8 py-10`}>
          <Skeleton className="aspect-[2/3] w-40 sm:w-56" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      </div>
    );

  if (event.isError)
    return (
      <div className={`${PAGE} py-10`}>
        <QueryError error={event.error} onRetry={() => void event.refetch()} />
      </div>
    );

  return <Film event={event.data} />;
}

function Film({ event }: { event: EventDetail }) {
  const [choosing, setChoosing] = useState(false);
  const facts = [
    formatDuration(event.durationMinutes),
    event.genres.join(', '),
    releaseLabel(event.releaseDate),
  ].filter(Boolean);
  const bookable = event.formats.length > 0;

  return (
    <>
      <title>{`${event.title} – Theatre Buddy`}</title>
      <section aria-labelledby="film-title" className="relative isolate overflow-hidden bg-ink">
        {event.posterUrl && (
          <img
            src={event.posterUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 -z-10 h-full w-full scale-110 object-cover opacity-60 blur-2xl"
          />
        )}
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/50" />
        <div
          className={`${PAGE} flex flex-col gap-6 py-8 sm:flex-row sm:items-end sm:gap-10 sm:py-12`}
        >
          {event.posterUrl && (
            <img
              src={event.posterUrl}
              alt=""
              width={400}
              height={600}
              className="aspect-[2/3] w-36 shrink-0 rounded-md border border-stage-line object-cover sm:w-60"
            />
          )}
          <div className="max-w-2xl text-bone">
            <h1 id="film-title" className="font-display text-4xl text-bone sm:text-6xl">
              {event.title}
            </h1>
            {bookable && (
              <ul aria-label="Formats" className="mt-4 flex flex-wrap gap-2">
                {event.formats.map((format) => (
                  <li
                    key={format}
                    className="rounded-sm border border-bone/70 px-2 py-0.5 text-sm font-semibold"
                  >
                    {format}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="rounded-sm bg-bone px-2 py-0.5 text-sm font-semibold text-ink">
                {event.language}
              </span>
              {event.certification && <Certificate value={event.certification} tone="dark" />}
            </p>
            <p className="mt-3 text-bone">
              {facts.map((fact, i) => (
                <span key={fact}>
                  {i > 0 && (
                    <span aria-hidden="true" className="px-2 text-bone-muted">
                      ·
                    </span>
                  )}
                  {fact}
                </span>
              ))}
            </p>
            <div className="mt-6">
              {!bookable ? (
                <p className="text-bone-muted">No shows are on sale for this movie right now.</p>
              ) : event.formats.length > 1 ? (
                <button type="button" className={BOOK_BUTTON} onClick={() => setChoosing(true)}>
                  Book tickets
                </button>
              ) : (
                <Link to={showtimesPath(event.slug)} className={BOOK_BUTTON}>
                  Book tickets
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className={`${PAGE} py-10`}>
        <section aria-labelledby="about-film" className="max-w-3xl">
          <h2 id="about-film" className="font-display text-2xl">
            About the movie
          </h2>
          <p className="mt-3 text-lg text-pretty text-ink">{event.synopsis}</p>
        </section>
      </div>

      <FormatChooser
        open={choosing}
        title={event.title}
        language={event.language}
        formats={event.formats}
        hrefFor={(format) => showtimesPath(event.slug, { format })}
        onClose={() => setChoosing(false)}
      />
    </>
  );
}
