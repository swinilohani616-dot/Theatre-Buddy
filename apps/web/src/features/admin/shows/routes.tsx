import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Shows section, under /admin. This section owns this file. */
export const showsRoutes: RouteObject[] = [
  { path: 'shows', element: <AdminPlaceholder title="Shows" /> },
];
