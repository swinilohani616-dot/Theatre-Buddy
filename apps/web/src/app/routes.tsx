import type { RouteObject } from 'react-router';
import { AccountPage } from '../auth/AccountPage';
import { LoginPage } from '../auth/LoginPage';
import { RegisterPage } from '../auth/RegisterPage';
import { RequireAuth } from '../auth/RequireAuth';
import { MovieDetailPage } from '../features/discovery/MovieDetailPage';
import { MoviesPage } from '../features/discovery/MoviesPage';
import { SearchPage } from '../features/discovery/SearchPage';
import { ShowPage } from '../features/discovery/ShowPage';
import { TheatreDetailPage } from '../features/discovery/TheatreDetailPage';
import { TheatresPage } from '../features/discovery/TheatresPage';
import { HomePage } from '../features/home/HomePage';
import { StatusPage } from '../features/status/StatusPage';
import { NotFoundPage } from './NotFoundPage';
import { RootLayout } from './RootLayout';
import { RouteErrorPage } from './RouteErrorPage';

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
      { path: 'status', Component: StatusPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
