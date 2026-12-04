import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button } from '../design-system/Button';
import { NotFoundPage } from './NotFoundPage';

/**
 * Router error boundary: catches render and loader errors anywhere in the route tree,
 * so one broken page never blanks the whole app.
 */
export function RouteErrorPage() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundPage />;
  }

  if (import.meta.env.DEV) {
    console.error(error);
  }

  return (
    <section
      role="alert"
      className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center bg-canvas px-6 text-ink"
    >
      <title>Something went wrong – Theatre Buddy</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">
        This page failed to load
      </h1>
      <p className="mt-3 text-ink-muted">
        Reload to try again. If it keeps happening, check the service status page.
      </p>
      <div className="mt-8 flex gap-3">
        <Button onClick={() => window.location.reload()}>Reload page</Button>
        <a
          href="/status"
          className="self-center rounded-sm text-sm text-ink underline underline-offset-2"
        >
          Service status
        </a>
      </div>
    </section>
  );
}
