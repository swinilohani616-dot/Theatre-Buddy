import { useQuery } from '@tanstack/react-query';
import type { EventDetail } from '@theatre-buddy/contracts';
import { motion } from 'framer-motion';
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

/** Primary action: night text on gold (8.4:1), 48px tall. */
export const BOOK_BUTTON =
  'inline-flex min-h-12 items-center justify-center rounded-md bg-signal px-10 font-ui text-base font-semibold tracking-[0.015em] text-night ' +
  'transition-colors duration-200 hover:bg-gold-soft active:bg-signal-deep';

/** The film's title block rises in once, line by line, when the page opens. */
const rise = {
  hidden: { opacity: 0, y: 16 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const } },
};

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
      <div aria-label="Loading movie" className="bg-canvas">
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
      <section
        aria-labelledby="film-title"
        className="grain relative isolate overflow-hidden border-b border-line bg-canvas"
      >
        {event.posterUrl && (
          <img
            src={event.posterUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-3xl"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--color-canvas)_10%,rgb(8_8_8/0.7)_60%,rgb(8_8_8/0.5)_100%)]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 -z-10 h-32 bg-[linear-gradient(0deg,var(--color-canvas),transparent)]"
        />
        <motion.div
          initial="hidden"
          animate="shown"
          variants={{ hidden: {}, shown: { transition: { staggerChildren: 0.08 } } }}
          className={`${PAGE} flex flex-col gap-8 py-12 sm:flex-row sm:items-end sm:gap-14 sm:py-20`}
        >
          {event.posterUrl && (
            <motion.img
              variants={rise}
              src={event.posterUrl}
              alt=""
              width={400}
              height={600}
              className="aspect-[2/3] w-40 shrink-0 rounded-sm object-cover shadow-[0_40px_100px_-30px_rgb(0_0_0/0.9)] ring-1 ring-gold/30 sm:w-72"
            />
          )}
          <div className="max-w-3xl text-bone">
            <motion.p
              variants={rise}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 font-ui text-sm text-gold"
            >
              <span>{event.language}</span>
              {event.certification && <Certificate value={event.certification} tone="dark" />}
            </motion.p>
            <motion.h1
              variants={rise}
              id="film-title"
              className="mt-4 font-display text-5xl leading-[0.95] font-light tracking-[-0.02em] text-balance text-bone sm:text-7xl"
            >
              {event.title}
            </motion.h1>
            <motion.p variants={rise} className="mt-6 font-ui text-sm text-bone-muted">
              {facts.map((fact, i) => (
                <span key={fact}>
                  {i > 0 && (
                    <span aria-hidden="true" className="px-2.5 text-gold/60">
                      /
                    </span>
                  )}
                  {fact}
                </span>
              ))}
            </motion.p>
            {bookable && (
              <motion.ul variants={rise} aria-label="Formats" className="mt-5 flex flex-wrap gap-2">
                {event.formats.map((format) => (
                  <li
                    key={format}
                    className="rounded-sm border border-white/20 px-2.5 py-1 font-ui text-xs font-medium tracking-[0.04em] text-bone"
                  >
                    {format}
                  </li>
                ))}
              </motion.ul>
            )}
            <motion.div variants={rise} className="mt-10">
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
            </motion.div>
          </div>
        </motion.div>
      </section>

      <div className={`${PAGE} py-16 sm:py-24`}>
        <section
          aria-labelledby="about-film"
          className="grid gap-6 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:gap-16"
        >
          <h2 id="about-film" className="font-display text-3xl font-light">
            About the movie
          </h2>
          <p className="max-w-[65ch] font-display text-xl leading-relaxed text-pretty text-ink/90 sm:text-2xl">
            {event.synopsis}
          </p>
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
