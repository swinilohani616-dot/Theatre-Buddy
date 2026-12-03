import type { RouteObject } from 'react-router';
import { PlatformAdminOnly } from '../users/PeopleUi';
import { AuditPage } from './AuditPage';

/** Routes for the admin Audit log section, under /admin. This section owns this file. */
export const auditRoutes: RouteObject[] = [
  {
    path: 'audit',
    element: (
      <PlatformAdminOnly title="Audit log">
        <AuditPage />
      </PlatformAdminOnly>
    ),
  },
];
