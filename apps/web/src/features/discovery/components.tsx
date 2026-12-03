import {
  AMENITY_LABELS,
  formatMoney,
  type EventSummary,
  type Showtime,
  type VenueSummary,
} from '@theatre-buddy/contracts';
import { Link } from 'react-router';
import { formatDuration, formatTime, relativeDayLabel } from '../../lib/format';

/** Movie poster with title underneath. Posters carry no text; the title is real text. */
export function PosterCard({ event }: { event: EventSummary }) {
  return (
    <Link to={`/movies/${event.slug}`} className="group flex flex-col gap-3 rounded-md">
      <div className="aspect-[2/3] overflow-hidden rounded-md bg-house-800">
        {event.posterUrl ? (
          <img
            src={event.posterUrl}
            alt=""
            width={400}
            height={600}
            loading="lazy"
            className="h-full w-full object-cover transition-opacity duration-[120ms] group-hover:opacity-90"
          />
        ) : null}
      </div>
      <div>
        <p className="font-semibold leading-snug group-hover:text-aisle">{event.title}</p>
        <p className="text-sm text-projector-muted">
          {[event.certification, event.language, formatDuration(event.durationMinutes)]
            .filter(Boolean)
            .join(', ')}
        </p>
      </div>
    </Link>
  );
}

/** Horizontal list of the next few days; the selected one is marked with aria-current. */
export function DateStrip({
  dates,
  selected,
  timeZone,
  onSelect,
}: {
  dates: string[];
  selected: string;
  timeZone: string;
  onSelect: (date: string) => void;
}) {
  return (
    <nav aria-label="Choose a date" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {dates.map((date) => {
        const active = date === selected;
        return (
          <button
            key={date}
            type="button"
            aria-current={active ? 'date' : undefined}
            onClick={() => onSelect(date)}
            className={`shrink-0 rounded-md border px-4 py-2 text-sm whitespace-nowrap ${
              active
                ? 'border-aisle bg-aisle font-semibold text-house-950'
                : 'border-house-600 text-projector-muted hover:text-projector'
            }`}
          >
            {relativeDayLabel(date, timeZone)}
          </button>
        );
      })}
    </nav>
  );
}

/** Show-time links: time, format and starting price, in the theatre's time zone. */
export function ShowtimeList({ shows, timeZone }: { shows: Showtime[]; timeZone: string }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {shows.map((show) => (
        <li key={show.id}>
          <Link
            to={`/shows/${show.id}`}
            className="flex flex-col rounded-md border border-house-600 px-3 py-2 hover:border-aisle"
          >
            <span className="tabular font-semibold">{formatTime(show.startsAt, timeZone)}</span>
            <span className="text-xs text-projector-muted">
              {show.format}
              {show.priceFrom ? `, from ${formatMoney(show.priceFrom)}` : ''}
              <span className="sr-only">, {show.hall.name}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function AmenityList({ amenities }: { amenities: VenueSummary['amenities'] }) {
  if (amenities.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Amenities">
      {amenities.map((amenity) => (
        <li
          key={amenity}
          className="rounded-sm bg-house-800 px-2 py-1 text-xs text-projector-muted"
        >
          {AMENITY_LABELS[amenity]}
        </li>
      ))}
    </ul>
  );
}

export function TheatreCard({ venue }: { venue: VenueSummary }) {
  return (
    <article className="flex flex-col gap-3 rounded-lg bg-house-900 p-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">
          <Link to={`/theatres/${venue.slug}`} className="hover:text-aisle">
            {venue.name}
          </Link>
        </h2>
        <p className="text-sm text-projector-muted">
          {venue.address.line1}, {venue.city.name}
        </p>
        <AmenityList amenities={venue.amenities} />
      </div>
      <div className="text-sm text-projector-muted sm:text-right">
        <p>
          {venue.halls.length} {venue.halls.length === 1 ? 'screen' : 'screens'}
        </p>
        {venue.priceFrom && (
          <p className="tabular text-projector">From {formatMoney(venue.priceFrom)}</p>
        )}
      </div>
    </article>
  );
}
