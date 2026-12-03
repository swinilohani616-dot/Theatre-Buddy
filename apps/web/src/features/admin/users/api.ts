import {
  adminLookupsSchema,
  adminUserDetailSchema,
  adminUserPageSchema,
  type AdminUserStatus,
  type AssignStaffRequest,
  type StaffRole,
  type UpdateAdminUserRequest,
  type UserRole,
} from '@theatre-buddy/contracts';
import { z } from 'zod';
import { apiRequest } from '../../../api/client';

/** Admin user management API (docs/04 §11), platform admins only. */

type Signal = { signal?: AbortSignal };
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});

/** Builds `?a=1&b=2`, skipping empty values. */
export function queryString(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export interface UserFilters {
  q?: string | undefined;
  role?: UserRole | undefined;
  status?: AdminUserStatus | undefined;
}

export const USERS_PAGE_SIZE = 25;

export const peopleKeys = {
  users: (filters: UserFilters, cursor: string | null) =>
    ['admin', 'users', filters, cursor] as const,
  usersAll: ['admin', 'users'] as const,
  user: (id: string) => ['admin', 'user', id] as const,
  lookups: ['admin', 'lookups'] as const,
};

export const fetchUsers = (filters: UserFilters, cursor: string | null, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/users${queryString({ ...filters, cursor, limit: USERS_PAGE_SIZE })}`,
    adminUserPageSchema,
    withSignal(options),
  );

export const fetchUser = (id: string, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/users/${encodeURIComponent(id)}`,
    adminUserDetailSchema,
    withSignal(options),
  );

export const updateUser = (id: string, change: UpdateAdminUserRequest) =>
  apiRequest(`/api/v1/admin/users/${encodeURIComponent(id)}`, adminUserDetailSchema, {
    method: 'PATCH',
    body: change,
  });

export const assignStaff = (id: string, input: AssignStaffRequest) =>
  apiRequest(
    `/api/v1/admin/users/${encodeURIComponent(id)}/staff-roles`,
    z.object({ id: z.string() }),
    { method: 'POST', body: input },
  );

export const unassignStaff = (id: string, assignmentId: string) =>
  apiRequest(
    `/api/v1/admin/users/${encodeURIComponent(id)}/staff-roles/${encodeURIComponent(assignmentId)}`,
    z.unknown(),
    { method: 'DELETE' },
  );

export const fetchLookups = (options: Signal = {}) =>
  apiRequest('/api/v1/admin/lookups', adminLookupsSchema, withSignal(options));

export const ROLE_LABELS: Record<UserRole, string> = {
  CUSTOMER: 'Customer',
  STAFF: 'Theatre staff',
  PLATFORM_ADMIN: 'Platform admin',
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  VENUE_MANAGER: 'Venue manager',
  BOX_OFFICE: 'Box office',
  SCANNER: 'Ticket scanner',
};
