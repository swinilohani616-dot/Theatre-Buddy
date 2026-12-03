import { Outlet, ScrollRestoration } from 'react-router';
import { ApiStatusIndicator } from '../features/status/ApiStatusIndicator';
import { DataAttribution } from './DataAttribution';
import { SiteHeader } from './SiteHeader';

export function RootLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-10 focus:rounded-md focus:bg-aisle focus:px-3 focus:py-2 focus:text-house-950"
      >
        Skip to content
      </a>
      <SiteHeader />

      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-house-800">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-projector-muted">
          <div className="flex flex-col gap-2">
            <p>Find your seat. Feel your view. Enjoy the show.</p>
            <DataAttribution />
          </div>
          <ApiStatusIndicator />
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
