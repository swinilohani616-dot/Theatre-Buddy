import type { RouteObject } from 'react-router';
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
      { path: 'status', Component: StatusPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
