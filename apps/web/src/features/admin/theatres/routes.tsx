import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Theatres section, under /admin. This section owns this file. */
export const theatresRoutes: RouteObject[] = [
  { path: 'theatres', element: <AdminPlaceholder title="Theatres" /> },
];
