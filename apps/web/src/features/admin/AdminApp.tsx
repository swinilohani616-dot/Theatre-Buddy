import { useRoutes } from 'react-router';
import { adminRoute } from './admin-routes';

/** Entry point of the lazily loaded admin bundle: renders the /admin/* route tree. */
export function AdminApp() {
  return useRoutes([adminRoute]);
}

/** For React Router's `lazy`. */
export const Component = AdminApp;
