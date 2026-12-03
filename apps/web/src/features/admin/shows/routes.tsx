import type { RouteObject } from 'react-router';
import { ShowDetailPage } from './detail/ShowDetailPage';
import { ShowsListPage } from './list/ShowsListPage';
import { SchedulePage } from './schedule/SchedulePage';
import { SeatMonitorPage } from './seats/SeatMonitorPage';

/** Routes for the admin Shows section, under /admin. This section owns this file. */
export const showsRoutes: RouteObject[] = [
  { path: 'shows', element: <ShowsListPage /> },
  { path: 'shows/new', element: <SchedulePage /> },
  { path: 'shows/:showId', element: <ShowDetailPage /> },
  { path: 'shows/:showId/seats', element: <SeatMonitorPage /> },
];
