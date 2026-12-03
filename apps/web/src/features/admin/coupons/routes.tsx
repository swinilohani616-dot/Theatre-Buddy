import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Coupons section, under /admin. This section owns this file. */
export const couponsRoutes: RouteObject[] = [
  { path: 'coupons', element: <AdminPlaceholder title="Coupons" /> },
];
