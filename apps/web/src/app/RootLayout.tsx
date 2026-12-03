import { Link, Outlet, ScrollRestoration } from 'react-router';
import { Wordmark } from '../design-system/Wordmark';
import { ApiStatusIndicator } from '../features/status/ApiStatusIndicator';

export function RootLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-10 focus:rounded-md focus:bg-aisle focus:px-3 focus:py-2 focus:text-house-950"
      >
        Skip to content
      </a>
      <header className="border-b border-house-800">
        <div className="mx-auto flex h-16 max-w-7xl items-center px-6">
          <Link to="/" className="rounded-sm" aria-label="Theatre Buddy home">
            <Wordmark />
          </Link>
        </div>
      </header>

      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-house-800">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-projector-muted">
          <p>Find your seat. Feel your view. Enjoy the show.</p>
          <ApiStatusIndicator />
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
