import { Link, Outlet, ScrollRestoration } from 'react-router';
import { Wordmark } from '../design-system/Wordmark';
import { ApiStatusIndicator } from '../features/status/ApiStatusIndicator';
import { DataAttribution } from './DataAttribution';
import { SiteHeader } from './SiteHeader';

const footerLink = 'rounded-sm text-sm text-ink-muted hover:text-ink hover:underline';

function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="flex max-w-md flex-col gap-3">
          <Wordmark size="sm" />
          <p className="text-sm text-ink-muted">Find your seat. Feel your view. Enjoy the show.</p>
          <DataAttribution />
        </div>
        <div className="flex flex-col gap-4 md:items-end">
          <nav aria-label="Footer">
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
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
    </footer>
  );
}

export function RootLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-signal focus:px-4 focus:py-2.5 focus:font-semibold focus:text-ink"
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
