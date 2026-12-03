import type { User } from '@theatre-buddy/contracts';

/**
 * Who may open the admin area. Platform admins see everything; staff see only the
 * theatres they are assigned to (the API scopes every request; this only shapes the UI).
 */
export function canUseAdmin(user: User | null): boolean {
  return user?.role === 'PLATFORM_ADMIN' || user?.role === 'STAFF';
}

export function isPlatformAdmin(user: User | null): boolean {
  return user?.role === 'PLATFORM_ADMIN';
}
