import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Skeleton } from '../design-system/Skeleton';
import { useSession } from './session';

/**
 * Route guard for signed-in pages. While the session is still being restored from the
 * refresh cookie it shows a placeholder instead of bouncing the user to sign-in.
 * (The API enforces access independently; this only shapes the UI.)
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'unknown') {
    return (
      <div
        aria-label="Loading your account"
        className="mx-auto w-full max-w-2xl space-y-3 px-6 py-12"
      >
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (status === 'anonymous') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return children;
}
