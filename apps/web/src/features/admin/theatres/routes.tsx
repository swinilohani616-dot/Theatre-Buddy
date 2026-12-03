import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router';
import { Skeleton } from '../../../design-system/Skeleton';
import { TheatreDetailPage } from './TheatreDetailPage';
import { TheatreListPage } from './TheatreListPage';
import { TheatreNewPage } from './TheatreNewPage';

/**
 * The layout editor pulls in the geometry package and the seat-map renderer; it is split
 * into its own chunk so the theatre list stays light. (The admin tree uses `useRoutes`, so
 * route-level `lazy` is not available; React.lazy does the same job.)
 */
const LayoutEditorPage = lazy(() =>
  import('./layout-editor/LayoutEditorPage').then((m) => ({ default: m.LayoutEditorPage })),
);

/** Routes for the admin Theatres section, under /admin. This section owns this file. */
export const theatresRoutes: RouteObject[] = [
  { path: 'theatres', element: <TheatreListPage /> },
  { path: 'theatres/new', element: <TheatreNewPage /> },
  { path: 'theatres/:venueId', element: <TheatreDetailPage /> },
  {
    path: 'theatres/:venueId/halls/:hallId/layout',
    element: (
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <LayoutEditorPage />
      </Suspense>
    ),
  },
];
