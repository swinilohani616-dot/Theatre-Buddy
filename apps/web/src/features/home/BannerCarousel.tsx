import type { EventSummary } from '@theatre-buddy/contracts';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '../../design-system/Button';
import { Icon, type IconName } from '../../design-system/Icon';
import { formatDuration } from '../../lib/format';

const INTERVAL_MS = 7000;

/** The slide's text rises in, line by line, when a new film comes in. */
const rise = {
  hidden: { opacity: 0, y: 18 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const } },
};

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
      className="inline-flex size-11 items-center justify-center rounded-full border border-white/20 text-bone transition-colors duration-200 hover:border-gold hover:text-gold-soft"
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
      className="focus-on-dark relative isolate overflow-hidden bg-canvas text-bone"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      {/* Blurred poster as the backdrop, under a night veil that keeps white text at AA. */}
      <AnimatePresence initial={false}>
        {current.posterUrl && (
          <motion.img
            key={current.id}
            src={current.posterUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover blur-3xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.55 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 1.2, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--color-canvas)_0%,rgb(8_8_8/0.86)_45%,rgb(8_8_8/0.55)_100%)]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-[linear-gradient(0deg,var(--color-canvas),transparent)]"
      />

      <div aria-live={rotating ? 'off' : 'polite'} className="mx-auto w-full max-w-7xl">
        <motion.div
          key={current.id}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${count}`}
          initial={reducedMotion ? false : 'hidden'}
          animate="shown"
          variants={{ hidden: {}, shown: { transition: { staggerChildren: 0.08 } } }}
          className="grid min-h-[34rem] items-center gap-8 px-4 pt-12 pb-28 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-12 sm:px-6 sm:pt-16 lg:min-h-[40rem] lg:gap-20"
        >
          <Link
            to={`/movies/${current.slug}`}
            tabIndex={-1}
            aria-hidden="true"
            className="order-last hidden w-48 shrink-0 overflow-hidden rounded-sm bg-ink-soft shadow-[0_40px_100px_-30px_rgb(0_0_0/0.9)] ring-1 ring-gold/30 sm:block lg:w-72"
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
          <div className="flex max-w-3xl flex-col items-start">
            <motion.p variants={rise} className="font-ui text-sm tracking-[0.04em] text-gold">
              {[current.certification, current.language, ...current.genres.slice(0, 3)]
                .filter(Boolean)
                .join(' · ')}
            </motion.p>
            <motion.h2
              variants={rise}
              className="mt-5 font-display text-5xl leading-[0.92] font-light tracking-[-0.02em] text-balance sm:text-6xl lg:text-7xl"
            >
              {current.title}
            </motion.h2>
            <motion.p variants={rise} className="mt-6 max-w-xl text-pretty text-bone/80 sm:text-lg">
              {pitch(current)}
            </motion.p>
            <motion.div variants={rise}>
              <Link
                to={`/movies/${current.slug}`}
                aria-label={`Book tickets for ${current.title}`}
                className={buttonClasses('primary', 'mt-9 px-8', 'lg')}
              >
                Book tickets
              </Link>
            </motion.div>
          </div>
        </motion.div>
      </div>

      {count > 1 && (
        <div className="absolute inset-x-0 bottom-0 mx-auto flex max-w-7xl items-center gap-3 px-4 pb-8 sm:px-6">
          <ControlButton label="Previous film" icon="chevron-left" onClick={() => go(index - 1)} />
          <ControlButton label="Next film" icon="chevron-right" onClick={() => go(index + 1)} />
          {!reducedMotion && (
            <ControlButton
              label={paused ? 'Play slideshow' : 'Pause slideshow'}
              icon={paused ? 'play' : 'pause'}
              onClick={() => setPaused((p) => !p)}
            />
          )}
          <p
            className="tabular ml-auto font-ui text-sm text-bone-muted sm:hidden"
            aria-hidden="true"
          >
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
                  className="group flex h-11 w-14 items-center justify-center"
                >
                  {/* A hairline per film; the current one fills with gold over its 7 s. */}
                  <span
                    aria-hidden="true"
                    className="relative block h-px w-10 overflow-hidden bg-white/25 transition-colors group-hover:bg-white/50"
                  >
                    {i === index && (
                      <motion.span
                        key={`${event.id}-${rotating ? 'run' : 'hold'}`}
                        className="absolute inset-0 origin-left bg-gold"
                        initial={{ scaleX: rotating ? 0 : 1 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: rotating ? INTERVAL_MS / 1000 : 0, ease: 'linear' }}
                      />
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
