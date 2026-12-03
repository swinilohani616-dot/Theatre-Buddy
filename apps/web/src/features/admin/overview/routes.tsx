import type { RouteObject } from 'react-router';
import { OverviewPage } from './OverviewPage';

/** Routes for the admin Overview section, under /admin. This section owns this file. */
export const overviewRoutes: RouteObject[] = [{ index: true, element: <OverviewPage /> }];
