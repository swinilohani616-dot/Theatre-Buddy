import type { ReactElement } from 'react';
import type { RouteObject } from 'react-router';
import { AccountPage } from '../auth/AccountPage';
import { LoginPage } from '../auth/LoginPage';
import { RegisterPage } from '../auth/RegisterPage';
import { RequireAuth } from '../auth/RequireAuth';
import { BookingPage } from '../features/bookings/BookingPage';
import { MyBookingsPage } from '../features/bookings/MyBookingsPage';
import { CheckoutPage } from '../features/checkout/CheckoutPage';
import { PaymentPage } from '../features/checkout/PaymentPage';
import { PaymentPendingPage } from '../features/checkout/PaymentPendingPage';
import { MovieDetailPage } from '../features/discovery/MovieDetailPage';
import { MoviesPage } from '../features/discovery/MoviesPage';
import { SearchPage } from '../features/discovery/SearchPage';
import { ShowtimesPage } from '../features/discovery/ShowtimesPage';
import { ShowPage } from '../features/discovery/ShowPage';
import { TheatreDetailPage } from '../features/discovery/TheatreDetailPage';
import { TheatresPage } from '../features/discovery/TheatresPage';
import { HomePage } from '../features/home/HomePage';
import { StatusPage } from '../features/status/StatusPage';
import { NotFoundPage } from './NotFoundPage';
import { RootLayout } from './RootLayout';
import { RouteErrorPage } from './RouteErrorPage';

const signedIn = (page: ReactElement) => <RequireAuth>{page}</RequireAuth>;

/** The route tree. Exported separately from the browser router so tests can use a memory router. */
export const routes: RouteObject[] = [
  {
    path: '/',
    Component: RootLayout,
    ErrorBoundary: RouteErrorPage,
    children: [
      { index: true, Component: HomePage },
      { path: 'movies', Component: MoviesPage },
      { path: 'movies/:slug', Component: MovieDetailPage },
      { path: 'movies/:slug/shows', Component: ShowtimesPage },
      { path: 'theatres', Component: TheatresPage },
      { path: 'theatres/:slug', Component: TheatreDetailPage },
      { path: 'shows/:showId', Component: ShowPage },
      { path: 'search', Component: SearchPage },
      { path: 'login', Component: LoginPage },
      { path: 'register', Component: RegisterPage },
      {
        path: 'account',
        element: (
          <RequireAuth>
            <AccountPage />
          </RequireAuth>
        ),
      },
      // Checkout and bookings (Phase 7): signed-in customers only.
      { path: 'checkout/:holdId', element: signedIn(<CheckoutPage />) },
      { path: 'bookings', element: signedIn(<MyBookingsPage />) },
      { path: 'bookings/:bookingId', element: signedIn(<BookingPage />) },
      { path: 'bookings/:bookingId/pay', element: signedIn(<PaymentPage />) },
      { path: 'bookings/:bookingId/pending', element: signedIn(<PaymentPendingPage />) },
      { path: 'status', Component: StatusPage },
      // Admin dashboard (Phase 8): its own lazily loaded bundle with its own route tree.
      { path: 'admin/*', lazy: () => import('../features/admin/AdminApp') },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
