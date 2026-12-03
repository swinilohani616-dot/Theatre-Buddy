import type { EventSummary } from '@theatre-buddy/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '../../design-system/Button';
import { Icon, type IconName } from '../../design-system/Icon';
import { formatDuration } from '../../lib/format';

const INTERVAL_MS = 7000;

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () =>
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => true,
  );
}

/** Our own one-line pitch for a slide, from the film's facts. */
function pitch(event: EventSummary): string {
  const genres = event.genres.slice(0, 2).join(' and ').toLowerCase();
  const facts = genres
    ? `${genres.charAt(0).toUpperCase()}${genres.slice(1)} in ${event.language}`
    : `In ${event.language}`;
  return `${facts}, ${formatDuration(event.durationMinutes)}. Pick a show and see the view from your seat before you pay.`;
}

function ControlButton({
  label,
  icon,
  onClick,
  pressed,
}: {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...(pressed !== undefined && { 'aria-pressed': pressed })}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-full border border-bone-muted/60 text-bone transition-colors duration-[120ms] hover:border-bone hover:bg-ink-soft"
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

/**
 * The home page banner: films now showing, one at a time, over a blurred copy of the poster.
 * Accessible carousel (WAI-ARIA APG): previous / next, a pause button, dots as buttons.
 * Rotates every 7 s only when motion is allowed, and stops while the pointer or keyboard
 * focus is inside it, or once the visitor has paused or picked a slide.
 */
export function BannerCarousel({ events }: { events: EventSummary[] }) {
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const count = events.length;
  const playing = !reducedMotion && !paused && count > 1;
  const rotating = playing && !hovered && !focused;

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [rotating, count]);

  if (count === 0) return null;
  const current = events[Math.min(index, count - 1)]!;
  const go = (next: number) => setIndex((next + count) % count);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured films"
      className="focus-on-dark relative isolate overflow-hidden rounded-lg bg-ink text-bone"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      {/* Blurred, dimmed poster as the backdrop; a flat ink veil keeps bone text at AA. */}
      {current.posterUrl && (
        <img
          key={current.id}
          src={current.posterUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-70 blur-2xl motion-safe:animate-[fade-in_400ms_ease-out]"
        />
      )}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/70" />

      <div aria-live={rotating ? 'off' : 'polite'}>
        <div
          key={current.id}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${count}`}
          className="grid items-center gap-6 px-5 pt-6 pb-24 motion-safe:animate-[fade-in_400ms_ease-out] sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10 sm:px-10 sm:pt-10 sm:pb-24 lg:px-14"
        >
          <Link
            to={`/movies/${current.slug}`}
            tabIndex={-1}
            aria-hidden="true"
            className="hidden w-40 shrink-0 overflow-hidden rounded-md border border-bone/15 bg-ink-soft sm:block lg:w-52"
          >
            {current.posterUrl ? (
              <img
                src={current.posterUrl}
                alt=""
                width={400}
                height={600}
                className="aspect-[2/3] w-full object-cover"
              />
            ) : (
              <div className="aspect-[2/3]" />
            )}
          </Link>
          <div className="flex max-w-2xl flex-col items-start">
            <p className="text-sm text-bone-muted">
              {[current.certification, current.language, ...current.genres.slice(0, 3)]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <h2 className="mt-2 font-display text-4xl leading-[0.95] text-balance sm:text-5xl lg:text-[4.5rem]">
              {current.title}
            </h2>
            <p className="mt-4 max-w-xl text-pretty text-bone/90">{pitch(current)}</p>
            <Link
              to={`/movies/${current.slug}`}
              aria-label={`Book tickets for ${current.title}`}
              className={buttonClasses('primary', 'mt-6', 'lg')}
            >
              Book tickets
            </Link>
          </div>
        </div>
      </div>

      {count > 1 && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 px-5 pb-5 sm:px-10 lg:px-14">
          <ControlButton label="Previous film" icon="chevron-left" onClick={() => go(index - 1)} />
          <ControlButton label="Next film" icon="chevron-right" onClick={() => go(index + 1)} />
          {!reducedMotion && (
            <ControlButton
              label={paused ? 'Play slideshow' : 'Pause slideshow'}
              icon={paused ? 'play' : 'pause'}
              onClick={() => setPaused((p) => !p)}
            />
          )}
          <p className="tabular ml-auto text-sm text-bone-muted sm:hidden" aria-hidden="true">
            {index + 1} / {count}
          </p>
          <ul className="ml-auto hidden items-center sm:flex" aria-label="Choose a film">
            {events.map((event, i) => (
              <li key={event.id}>
                <button
                  type="button"
                  aria-label={`Show ${event.title}`}
                  aria-current={i === index ? 'true' : undefined}
                  onClick={() => {
                    go(i);
                    setPaused(true);
                  }}
                  className="group flex size-11 items-center justify-center rounded-full"
                >
                  <span
                    aria-hidden="true"
                    className={`block h-1.5 rounded-full transition-all duration-[220ms] ${
                      i === index ? 'w-6 bg-signal' : 'w-1.5 bg-bone-muted group-hover:bg-bone'
                    }`}
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
