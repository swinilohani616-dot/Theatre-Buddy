import type { AdminUserStatus, ErrorCode, UserRole } from '@theatre-buddy/contracts';

export interface UserState {
  id: string;
  role: UserRole;
  status: AdminUserStatus;
}

export interface UserChange {
  role?: UserRole | undefined;
  status?: AdminUserStatus | undefined;
}

/** Whether the account counts as an active platform admin before or after a change. */
export const isActiveAdmin = (user: { role: UserRole; status: AdminUserStatus }) =>
  user.role === 'PLATFORM_ADMIN' && user.status === 'ACTIVE';

export function applyChange(user: UserState, change: UserChange): UserState {
  return { ...user, role: change.role ?? user.role, status: change.status ?? user.status };
}

/**
 * Safety rules for `PATCH /admin/users/{id}` (docs/04 §11), as a pure function:
 * 1. An admin cannot demote or suspend themselves (they could lock themselves out).
 * 2. The last active platform admin cannot be demoted or suspended (nobody could undo it).
 *
 * `activeAdminCount` must be read with the active admins' rows locked, in the same
 * transaction that applies the change; otherwise two admins demoting each other at the same
 * moment could both see "two admins left" and both succeed.
 */
export function userChangeViolation(input: {
  actorId: string;
  target: UserState;
  change: UserChange;
  activeAdminCount: number;
}): Extract<ErrorCode, 'CANNOT_CHANGE_OWN_ACCOUNT' | 'LAST_PLATFORM_ADMIN'> | null {
  const { target, change } = input;
  const next = applyChange(target, change);
  const demotesOrSuspends =
    next.role !== target.role || (target.status === 'ACTIVE' && next.status === 'SUSPENDED');
  if (input.actorId === target.id && demotesOrSuspends) return 'CANNOT_CHANGE_OWN_ACCOUNT';
  if (isActiveAdmin(target) && !isActiveAdmin(next) && input.activeAdminCount <= 1) {
    return 'LAST_PLATFORM_ADMIN';
  }
  return null;
}
