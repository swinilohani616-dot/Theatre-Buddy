import type { RouteObject } from 'react-router';
import { PlatformAdminOnly } from '../users/PeopleUi';
import { CouponsPage } from './CouponsPage';

/** Routes for the admin Coupons section, under /admin. This section owns this file. */
export const couponsRoutes: RouteObject[] = [
  {
    path: 'coupons',
    element: (
      <PlatformAdminOnly title="Coupons">
        <CouponsPage />
      </PlatformAdminOnly>
    ),
  },
];
