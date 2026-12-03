import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Users section, under /admin. This section owns this file. */
export const usersRoutes: RouteObject[] = [
  { path: 'users', element: <AdminPlaceholder title="Users" /> },
];
