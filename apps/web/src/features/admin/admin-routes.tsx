import type { RouteObject } from 'react-router';
import { AdminLayout } from './AdminLayout';
import { auditRoutes } from './audit/routes';
import { bookingsRoutes } from './bookings/routes';
import { couponsRoutes } from './coupons/routes';
import { overviewRoutes } from './overview/routes';
import { showsRoutes } from './shows/routes';
import { theatresRoutes } from './theatres/routes';
import { usersRoutes } from './users/routes';

/**
 * The /admin route tree, loaded lazily from the app routes so customers never download
 * admin code. Each section contributes its own routes file.
 */
export const adminRoute: RouteObject = {
  Component: AdminLayout,
  children: [
    ...overviewRoutes,
    ...theatresRoutes,
    ...showsRoutes,
    ...bookingsRoutes,
    ...couponsRoutes,
    ...usersRoutes,
    ...auditRoutes,
  ],
};
