import { AnimatePresence } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Wordmark } from '../design-system/Wordmark';
import { IntroExperience } from '../features/intro/IntroExperience';
import { markIntroSeen, shouldShowIntro } from '../features/intro/intro-state';
import { ApiStatusIndicator } from '../features/status/ApiStatusIndicator';
import { DataAttribution } from './DataAttribution';
import { SiteHeader } from './SiteHeader';

const footerLink =
  'rounded-sm font-ui text-sm text-ink-muted transition-colors duration-200 hover:text-gold-soft';

function SiteFooter() {
  return (
    <footer className="grain mt-24 border-t border-line">
      <div aria-hidden="true" className="rule-gold" />
      <div className="mx-auto grid max-w-7xl gap-12 px-4 pt-16 pb-10 sm:px-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex max-w-md flex-col gap-5">
          <Wordmark size="sm" />
          <p className="font-display text-3xl leading-tight font-light text-ink">
            Find your seat. Feel your view. Enjoy the show.
          </p>
        </div>
        <div className="flex flex-col gap-6 md:items-end">
          <nav aria-label="Footer">
            <ul className="flex flex-wrap gap-x-8 gap-y-3">
              <li>
                <Link to="/movies" className={footerLink}>
                  Movies
                </Link>
              </li>
              <li>
                <Link to="/theatres" className={footerLink}>
                  Cinemas
                </Link>
              </li>
              <li>
                <Link to="/bookings" className={footerLink}>
                  Your tickets
                </Link>
              </li>
            </ul>
          </nav>
          <ApiStatusIndicator />
        </div>
      </div>
      <div className="mx-auto flex max-w-7xl flex-col gap-3 border-t border-line/60 px-4 py-6 sm:px-6 md:flex-row md:items-center md:justify-between">
        <DataAttribution />
        <p className="font-ui text-xs text-ink-faint">© {new Date().getFullYear()} Theatre Buddy</p>
      </div>
    </footer>
  );
}

/**
 * The animated introduction over the site, on entry at the home page (features/intro).
 * Decided once, when the site first renders; the site behind it is inert until the visitor
 * enters, and the page does not scroll until the exit sequence has finished.
 */
function useIntro() {
  const location = useLocation();
  const [open, setOpen] = useState(() => shouldShowIntro(location.pathname, location.search));
  const [covering, setCovering] = useState(open);
  useEffect(() => {
    if (!covering) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [covering]);
  return {
    open,
    covering,
    enter: () => {
      markIntroSeen();
      setOpen(false);
    },
    done: () => setCovering(false),
  };
}

export function RootLayout() {
  const intro = useIntro();
  return (
    <>
      <AnimatePresence onExitComplete={intro.done}>
        {intro.open && <IntroExperience key="intro" onEnter={intro.enter} />}
      </AnimatePresence>
      <SiteShell inert={intro.open} />
    </>
  );
}

function SiteShell({ inert }: { inert: boolean }) {
  return (
    <div
      inert={inert}
      aria-hidden={inert || undefined}
      className="flex min-h-dvh flex-col bg-canvas text-ink"
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-signal focus:px-4 focus:py-2.5 focus:font-ui focus:font-semibold focus:text-night"
      >
        Skip to content
      </a>
      <SiteHeader />

      <main id="main" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
        <Outlet />
      </main>

      <SiteFooter />
      <ScrollRestoration />
    </div>
  );
}
