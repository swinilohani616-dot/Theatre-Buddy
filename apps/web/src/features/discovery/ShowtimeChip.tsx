import { formatMoney, type Showtime } from '@theatre-buddy/contracts';
import { Link } from 'react-router';
import { formatTime } from '../../lib/format';
import { AVAILABILITY_LABELS, availabilityOf, type Availability } from './showtimes';

/** Outline colour per state; the state is also given in words (visible and in the name). */
const OUTLINE: Record<Availability, string> = {
  available: 'border-success/70',
  filling: 'border-marquee/80',
  'nearly-full': 'border-danger/80',
  unavailable: 'border-line',
};

/** A small mark before the state word, so colour is never the only cue. */
function StateMark({ state }: { state: Availability }) {
  if (state === 'available') return null;
  const fill =
    state === 'filling' ? 'bg-marquee' : state === 'nearly-full' ? 'bg-danger' : 'bg-ink-faint';
  return <span aria-hidden="true" className={`inline-block size-1.5 rounded-full ${fill}`} />;
}

/**
 * One show time: mono time, format tag, and its availability as the outline colour plus a
 * word for "filling fast" / "almost full". Unavailable times are shown but disabled.
 */
export function ShowtimeChip({
  show,
  timeZone,
  now,
}: {
  show: Showtime;
  timeZone: string;
  now?: Date;
}) {
  const state = availabilityOf(show, now);
  const time = formatTime(show.startsAt, timeZone);
  const price = show.priceFrom ? `from ${formatMoney(show.priceFrom)}` : null;
  const name = [
    time,
    show.format,
    show.hall.name,
    state === 'available' ? null : AVAILABILITY_LABELS[state],
    state === 'unavailable' ? null : price,
  ]
    .filter(Boolean)
    .join(', ');

  const body = (
    <>
      <span className="font-mono text-base font-medium tabular">{time}</span>
      <span className="flex items-center gap-1.5 text-xs text-ink-muted">
        <span>{show.format}</span>
        {state !== 'available' && (
          <>
            <StateMark state={state} />
            <span>{state === 'unavailable' ? 'Sold out' : AVAILABILITY_LABELS[state]}</span>
          </>
        )}
      </span>
    </>
  );
  const base = `flex min-h-11 min-w-24 flex-col items-center justify-center gap-0.5 rounded-md border-[1.5px] bg-paper px-3 py-1.5 ${OUTLINE[state]}`;

  if (state === 'unavailable') {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={name}
        className={`${base} cursor-not-allowed border-dashed text-ink-faint opacity-70`}
      >
        {body}
      </span>
    );
  }
  return (
    <Link
      to={`/shows/${show.id}`}
      aria-label={name}
      title={price ? `${show.hall.name}, ${price}` : show.hall.name}
      data-availability={state}
      className={`${base} text-ink transition-colors duration-200 hover:border-gold hover:bg-gold/5 hover:text-gold-soft`}
    >
      {body}
    </Link>
  );
}

export function ShowtimeChips({
  shows,
  timeZone,
  now,
}: {
  shows: Showtime[];
  timeZone: string;
  now?: Date;
}) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Show times">
      {shows.map((show) => (
        <li key={show.id}>
          <ShowtimeChip show={show} timeZone={timeZone} {...(now && { now })} />
        </li>
      ))}
    </ul>
  );
}

/** Key to the chip colours, shown once below the list. */
export function AvailabilityLegend() {
  const items: { state: Availability; label: string }[] = [
    { state: 'available', label: 'Available' },
    { state: 'filling', label: 'Filling fast' },
    { state: 'nearly-full', label: 'Almost full' },
    { state: 'unavailable', label: 'Sold out or closed' },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-ui text-xs text-ink-muted">
      <h2 className="sr-only">Key to show times</h2>
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {items.map(({ state, label }) => (
          <li key={state} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`inline-block h-3 w-5 rounded-sm border-[1.5px] ${OUTLINE[state]} ${
                state === 'unavailable' ? 'border-dashed' : ''
              }`}
            />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
