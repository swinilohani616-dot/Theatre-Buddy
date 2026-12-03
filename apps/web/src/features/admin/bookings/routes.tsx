import type { RouteObject } from 'react-router';
import { AdminPlaceholder } from '../AdminPlaceholder';

/** Routes for the admin Bookings section, under /admin. This section owns this file. */
export const bookingsRoutes: RouteObject[] = [
  { path: 'bookings', element: <AdminPlaceholder title="Bookings" /> },
];
