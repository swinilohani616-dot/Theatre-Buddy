import {
  AMENITY_LABELS,
  formatMoney,
  SHOW_FORMATS,
  type EventSummary,
  type VenueSummary,
} from '@theatre-buddy/contracts';
import { Link } from 'react-router';

/** Shared page frame for discovery pages: same width and gutters everywhere. */
export const PAGE = 'mx-auto w-full max-w-7xl px-4 sm:px-6';

/** Certificate badge, e.g. "UA16+": a small outlined tag next to film facts. */
export function Certificate({ value, tone = 'light' }: { value: string; tone?: 'light' | 'dark' }) {
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 font-ui text-xs font-medium leading-5 ${
        tone === 'light' ? 'border-gold/60 text-gold' : 'border-gold/60 text-gold-soft'
      }`}
    >
      <span className="sr-only">Certificate </span>
      {value}
    </span>
  );
}

/** Movie poster card: poster, then the title and certificate/language as real text. */
export function PosterCard({ event }: { event: EventSummary }) {
  return (
    <Link to={`/movies/${event.slug}`} className="group flex flex-col gap-3 rounded-sm">
      <div className="aspect-[2/3] overflow-hidden rounded-sm bg-sunk ring-1 ring-line transition-[box-shadow,transform] duration-500 ease-[var(--ease-lumina)] group-hover:-translate-y-1 group-hover:shadow-[0_30px_60px_-30px_rgb(197_160_89/0.45)] group-hover:ring-gold/50 motion-reduce:group-hover:translate-y-0">
        {event.posterUrl ? (
          <img
            src={event.posterUrl}
            alt=""
            width={400}
            height={600}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-[var(--ease-lumina)] group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : (
          <div className="flex h-full items-end p-3 font-display text-xl font-light text-ink-muted">
            {event.title}
          </div>
        )}
      </div>
      <div>
        <p className="font-display text-xl leading-snug text-ink transition-colors duration-200 group-hover:text-gold-soft">
          {event.title}
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 font-ui text-xs text-ink-muted">
          {event.certification && <Certificate value={event.certification} />}
          <span>{event.language}</span>
        </p>
      </div>
    </Link>
  );
}

export function AmenityList({
  amenities,
  label = 'Amenities',
}: {
  amenities: VenueSummary['amenities'];
  label?: string;
}) {
  if (amenities.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted" aria-label={label}>
      {amenities.map((amenity) => (
        <li key={amenity} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1 rounded-full bg-gold/70" />
          {AMENITY_LABELS[amenity]}
        </li>
      ))}
    </ul>
  );
}

export function TheatreCard({
  venue,
  headingLevel = 2,
}: {
  venue: VenueSummary;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  const formats = SHOW_FORMATS.filter((f) => venue.halls.some((h) => h.formats.includes(f)));
  return (
    <article className="flex flex-col gap-4 rounded-lg border border-line bg-paper p-6 transition-colors duration-300 hover:border-gold/50 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-2">
        <Heading className="font-display text-2xl leading-snug">
          <Link
            to={`/theatres/${venue.slug}`}
            className="transition-colors duration-200 hover:text-gold-soft"
          >
            {venue.name}
          </Link>
        </Heading>
        <p className="text-sm text-ink-muted">
          {venue.address.line1}, {venue.city.name}
        </p>
        <AmenityList amenities={venue.amenities} />
      </div>
      <div className="flex shrink-0 flex-col gap-1 font-ui text-sm text-ink-muted sm:items-end sm:text-right">
        <p>
          {venue.halls.length} {venue.halls.length === 1 ? 'screen' : 'screens'}
          {formats.length > 0 && <span>, {formats.join(', ')}</span>}
        </p>
        {venue.priceFrom && (
          <p className="tabular text-gold-soft">From {formatMoney(venue.priceFrom)}</p>
        )}
      </div>
    </article>
  );
}
