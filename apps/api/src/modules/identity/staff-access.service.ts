import { Inject, Injectable } from '@nestjs/common';
import type { StaffRole } from '@theatre-buddy/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import { venueStaffRoles } from '../../../database/schema/index.js';
import type { AuthUser } from '../../platform/auth/token.service.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';
import { DomainError } from '../../platform/http/domain-error.js';

/**
 * Venue-scoped authorization (docs/08 §2). Platform admins may manage every venue;
 * staff only the venues they hold one of the required roles for.
 */
@Injectable()
export class StaffAccessService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async canManageVenue(
    user: AuthUser,
    venueId: string,
    roles: StaffRole[] = ['VENUE_MANAGER'],
  ): Promise<boolean> {
    if (user.role === 'PLATFORM_ADMIN') return true;
    if (user.role !== 'STAFF') return false;
    const [row] = await this.db
      .select({ id: venueStaffRoles.id })
      .from(venueStaffRoles)
      .where(
        and(
          eq(venueStaffRoles.userId, user.id),
          eq(venueStaffRoles.venueId, venueId),
          inArray(venueStaffRoles.role, roles),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async assertCanManageVenue(
    user: AuthUser,
    venueId: string,
    roles: StaffRole[] = ['VENUE_MANAGER'],
  ): Promise<void> {
    if (!(await this.canManageVenue(user, venueId, roles))) {
      throw new DomainError('FORBIDDEN', { detail: 'You do not manage this theatre.' });
    }
  }
}
