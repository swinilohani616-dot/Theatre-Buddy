import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Overview section, under /admin. This section owns this file. */
export const overviewRoutes: RouteObject[] = [
  { index: true, element: <AdminPlaceholder title="Overview" /> },
];
