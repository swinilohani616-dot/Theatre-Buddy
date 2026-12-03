import type { RouteObject } from 'react-router';
import { BookingDetailPage } from './detail/BookingDetailPage';
import { BookingsSearchPage } from './BookingsSearchPage';

/** Routes for the admin Bookings section, under /admin. This section owns this file. */
export const bookingsRoutes: RouteObject[] = [
  { path: 'bookings', element: <BookingsSearchPage /> },
  { path: 'bookings/:bookingId', element: <BookingDetailPage /> },
];
