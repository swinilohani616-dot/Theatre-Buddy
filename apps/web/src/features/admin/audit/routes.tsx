import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Audit log section, under /admin. This section owns this file. */
export const auditRoutes: RouteObject[] = [
  { path: 'audit', element: <AdminPlaceholder title="Audit log" /> },
];
