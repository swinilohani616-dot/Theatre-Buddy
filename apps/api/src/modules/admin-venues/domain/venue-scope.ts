import type { StaffRole } from '@theatre-buddy/contracts';

/**
 * Which theatres an admin user may see (docs/08 §2). Platform admins see every theatre;
 * staff see the theatres they hold any `venue_staff_roles` row for. Customers see none
 * (the controller's @Roles already refuses them).
 */
export type VenueScope =
  { all: true } | { all: false; roles: ReadonlyMap<string, readonly StaffRole[]> };

export function scopeIncludes(scope: VenueScope, venueId: string): boolean {
  return scope.all || scope.roles.has(venueId);
}

/** Venue ids in a staff scope; `null` means "every theatre". */
export function scopedVenueIds(scope: VenueScope): string[] | null {
  return scope.all ? null : [...scope.roles.keys()];
}

/** Managers (and platform admins) may change a theatre; other staff may only look. */
export function canManage(scope: VenueScope, venueId: string): boolean {
  return scope.all || (scope.roles.get(venueId) ?? []).includes('VENUE_MANAGER');
}

export function rolesAt(scope: VenueScope, venueId: string): StaffRole[] {
  return scope.all ? [] : [...(scope.roles.get(venueId) ?? [])];
}
