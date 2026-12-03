import type { AuthUser } from '../../../platform/auth/token.service.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';

/**
 * Which theatres an admin user may see and manage (docs/08 §2). Platform admins: all of them.
 * Staff: the theatres they hold any role at may be seen (box office, scanners, managers);
 * only VENUE_MANAGER may change shows, block seats or refund. Customers: none (the
 * controllers' @Roles already refuse them).
 */
export class VenueScope {
  private constructor(
    readonly all: boolean,
    private readonly visible: ReadonlySet<string>,
    private readonly managed: ReadonlySet<string>,
  ) {}

  static async load(db: Queryable, user: AuthUser): Promise<VenueScope> {
    if (user.role === 'PLATFORM_ADMIN') return new VenueScope(true, new Set(), new Set());
    if (user.role !== 'STAFF') return new VenueScope(false, new Set(), new Set());
    const { rows } = await db.query<{ venue_id: string; role: string }>(
      `SELECT venue_id, role::text AS role FROM venue_staff_roles WHERE user_id = $1`,
      [user.id],
    );
    return new VenueScope(
      false,
      new Set(rows.map((r) => r.venue_id)),
      new Set(rows.filter((r) => r.role === 'VENUE_MANAGER').map((r) => r.venue_id)),
    );
  }

  /** Venue ids to filter list queries by; null means "every venue". */
  get venueIds(): string[] | null {
    return this.all ? null : [...this.visible];
  }

  canView(venueId: string): boolean {
    return this.all || this.visible.has(venueId);
  }

  canManage(venueId: string): boolean {
    return this.all || this.managed.has(venueId);
  }

  /** Staff of another theatre are refused (403), like the existing admin endpoints. */
  assertCanView(venueId: string): void {
    if (!this.canView(venueId)) {
      throw new DomainError('FORBIDDEN', { detail: 'You do not work at this theatre.' });
    }
  }

  assertCanManage(venueId: string): void {
    if (!this.canManage(venueId)) {
      throw new DomainError('FORBIDDEN', { detail: 'You do not manage this theatre.' });
    }
  }
}
