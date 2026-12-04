import { useQuery } from '@tanstack/react-query';
import type { ShowDetail } from '@theatre-buddy/contracts';
import { Link } from 'react-router';
import { catalogKeys, fetchVenueShows } from '../../api/catalog';
import { formatDateTime, formatDuration, formatTime, todayIn } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import {
  AVAILABILITY_LABELS,
  availabilityOf,
  showtimesPath,
  type Availability,
} from '../discovery/showtimes';

/** Outline per availability (as on the show-times page); the state is also given in words. */
const OUTLINE: Record<Availability, string> = {
  available: 'border-success/70',
  filling: 'border-marquee/80',
  'nearly-full': 'border-danger/80',
  unavailable: 'border-dashed border-line',
};

/**
 * The seat page's title bar (light, above the stage): film, certificate, format, cinema and
 * date, with a strip of the film's other show times at this cinema that day.
 */
export function ShowTitleBar({ show }: { show: ShowDetail }) {
  return (
    <div className="grain border-b border-line">
      <div className="mx-auto flex w-full max-w-7xl gap-5 px-4 py-6 sm:px-6 sm:py-8">
        {show.event.posterUrl && (
          <img
            src={show.event.posterUrl}
            alt=""
            className="hidden aspect-[2/3] w-20 shrink-0 rounded-sm object-cover ring-1 ring-line sm:block"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="font-display text-3xl leading-tight font-light sm:text-4xl">
              <Link
                to={`/movies/${show.event.slug}`}
                className="transition-colors duration-200 hover:text-gold-soft"
              >
                {show.event.title}
              </Link>
            </p>
            {show.event.certification && (
              <span
                className="rounded-sm border border-gold/60 px-1.5 font-ui text-xs font-medium text-gold"
                title="Certificate"
              >
                {show.event.certification}
              </span>
            )}
            <span className="rounded-sm border border-line px-1.5 font-ui text-xs font-medium text-ink-muted">
              {show.format}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-ink-muted">
            <h1 className="font-ui text-base font-medium text-ink">
              {formatDateTime(show.startsAt, show.venue.timezone)}
            </h1>
            <span>
              <Link
                to={`/theatres/${show.venue.slug}`}
                className="underline-offset-2 hover:underline"
              >
                {show.venue.name}
              </Link>
              , {show.hall.name}
            </span>
            <span>
              {show.event.language} · {formatDuration(show.event.durationMinutes)}
            </span>
            <Link
              to={showtimesPath(show.event.slug, {
                date: todayIn(show.venue.timezone, new Date(show.startsAt)),
              })}
              className="text-gold underline decoration-gold/40 underline-offset-4 transition-colors hover:text-gold-soft hover:decoration-gold-soft"
            >
              Other cinemas and times
            </Link>
          </div>
          <TimeChipStrip show={show} />
        </div>
      </div>
    </div>
  );
}

/**
 * Other shows of the same film at this cinema on the same day, as time chips. The current
 * show is marked; shows not on sale or already started are shown but cannot be chosen.
 */
export function TimeChipStrip({ show }: { show: ShowDetail }) {
  const date = todayIn(show.venue.timezone, new Date(show.startsAt));
  const day = useQuery({
    queryKey: catalogKeys.venueShows(show.venue.slug, date),
    queryFn: ({ signal }) => fetchVenueShows(show.venue.slug, date, { signal }),
    staleTime: 60_000,
  });
  const now = useNow(30_000);
  const shows = day.data?.events.find((entry) => entry.event.id === show.event.id)?.shows ?? [];
  if (shows.length < 2) return null;

  return (
    <nav aria-label="Show times" className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
      <ul className="flex gap-2 pb-1">
        {[...shows]
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((slot) => {
            const time = formatTime(slot.startsAt, show.venue.timezone);
            const current = slot.id === show.id;
            const state = availabilityOf(slot, new Date(now));
            const open = state !== 'unavailable';
            const stateWord = state === 'available' ? '' : AVAILABILITY_LABELS[state];
            const base =
              'flex min-h-12 min-w-24 flex-col items-center justify-center rounded-md border px-3 py-1 text-center font-ui transition-colors duration-200';
            const body = (
              <>
                <span className="font-mono text-sm font-medium tabular">{time}</span>
                <span className="text-[0.6875rem] leading-tight">
                  {slot.format}
                  {show.hall.id !== slot.hall.id ? ` · ${slot.hall.name}` : ''}
                  {!current && stateWord ? ` · ${stateWord}` : ''}
                </span>
              </>
            );
            return (
              <li key={slot.id} className="shrink-0">
                {current ? (
                  <span
                    aria-current="page"
                    aria-label={`${time}, ${slot.format}, this show`}
                    className={`${base} border-gold bg-gold text-night`}
                  >
                    {body}
                  </span>
                ) : open ? (
                  <Link
                    to={`/shows/${slot.id}`}
                    aria-label={[time, slot.format, stateWord].filter(Boolean).join(', ')}
                    className={`${base} ${OUTLINE[state]} text-ink hover:border-gold hover:text-gold-soft`}
                  >
                    {body}
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    aria-label={`${time}, ${slot.format}, not available`}
                    className={`${base} ${OUTLINE.unavailable} text-ink-muted`}
                  >
                    {body}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </nav>
  );
}
