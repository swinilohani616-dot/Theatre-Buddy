import type { RouteObject } from 'react-router';
import { PlatformAdminOnly } from './PeopleUi';
import { UserDetailPage } from './UserDetailPage';
import { UsersPage } from './UsersPage';

/** Routes for the admin Users section, under /admin. This section owns this file. */
export const usersRoutes: RouteObject[] = [
  {
    path: 'users',
    element: (
      <PlatformAdminOnly title="Users">
        <UsersPage />
      </PlatformAdminOnly>
    ),
  },
  {
    path: 'users/:userId',
    element: (
      <PlatformAdminOnly title="User">
        <UserDetailPage />
      </PlatformAdminOnly>
    ),
  },
];
