import { Injectable } from '@nestjs/common';
import type {
  AdminCity,
  AdminHallDetail,
  AdminOverview,
  AdminVenueDetail,
  AdminVenueListQuery,
  AdminVenuePage,
  LayoutSpec,
  LayoutValidationReport,
  LayoutVersion,
  LayoutVersionSpec,
} from '@theatre-buddy/contracts';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { buildOverview, localDate } from '../domain/overview.js';
import { validateSpec } from '../domain/validate-spec.js';
import { decodeVenueCursor, encodeVenueCursor } from '../domain/venue-cursor.js';
import {
  canManage,
  rolesAt,
  scopedVenueIds,
  scopeIncludes,
  type VenueScope,
} from '../domain/venue-scope.js';
import { AdminVenuesRepository, amenitiesOf } from '../infrastructure/admin-venues.repo.js';
import { OverviewRepository } from '../infrastructure/overview.repo.js';

/** Time zone that labels the sales series when the caller has no theatres at all. */
const FALLBACK_TIME_ZONE = 'UTC';

/**
 * Admin reads for Phase 8A: overview, theatres, halls and layout versions. Every method
 * resolves the caller's theatre scope first; out-of-scope theatres are 403 (they exist, the
 * caller just may not see them) and unknown ids are 404.
 */
@Injectable()
export class AdminVenuesService {
  constructor(
    private readonly repo: AdminVenuesRepository,
    private readonly overviewRepo: OverviewRepository,
  ) {}

  async scopeOf(user: AuthUser): Promise<VenueScope> {
    if (user.role === 'PLATFORM_ADMIN') return { all: true };
    if (user.role !== 'STAFF') return { all: false, roles: new Map() };
    return { all: false, roles: await this.repo.staffRoles(user.id) };
  }

  /** Throws unless the caller may see (or, with `manage`, change) the theatre. */
  private assertAccess(scope: VenueScope, venueId: string, manage = false): void {
    const allowed = manage ? canManage(scope, venueId) : scopeIncludes(scope, venueId);
    if (!allowed) {
      throw new DomainError('FORBIDDEN', {
        detail: manage ? 'You do not manage this theatre.' : 'You do not work at this theatre.',
      });
    }
  }

  // Overview -------------------------------------------------------------------------

  async overview(user: AuthUser, now = new Date()): Promise<AdminOverview> {
    const scope = await this.scopeOf(user);
    const ids = scopedVenueIds(scope);
    const [venueCount, timeZone, shows, sales] = await Promise.all([
      this.overviewRepo.venueCount(ids),
      this.overviewRepo.referenceTimeZone(ids),
      this.overviewRepo.todaysShows(ids),
      this.overviewRepo.sales(ids),
    ]);
    return buildOverview({
      now,
      today: localDate(now, timeZone ?? FALLBACK_TIME_ZONE),
      allTheatres: scope.all,
      venueCount,
      shows,
      sales,
    });
  }

  // Theatres -----------------------------------------------------------------------------

  async listVenues(user: AuthUser, query: AdminVenueListQuery): Promise<AdminVenuePage> {
    const scope = await this.scopeOf(user);
    const rows = await this.repo.listVenues(
      scopedVenueIds(scope),
      query,
      decodeVenueCursor(query.cursor),
    );
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodeVenueCursor({ name: last.name, id: last.id })
          : null,
    };
  }

  async venue(user: AuthUser, venueId: string): Promise<AdminVenueDetail> {
    const record = await this.repo.findVenue(venueId);
    if (!record) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
    const scope = await this.scopeOf(user);
    this.assertAccess(scope, venueId);
    const [halls, seatCategories] = await Promise.all([
      this.repo.halls(venueId),
      this.repo.seatCategories(venueId),
    ]);
    return {
      id: record.id,
      slug: record.slug,
      name: record.name,
      venueType: record.venue_type,
      status: record.status,
      city: { id: record.city_id, name: record.city_name },
      addressLine1: record.address_line1,
      addressLine2: record.address_line2,
      postalCode: record.postal_code,
      latitude: record.latitude,
      longitude: record.longitude,
      timezone: record.timezone,
      currency: record.currency,
      taxRateBps: record.tax_rate_bps,
      convenienceFeeMinor: Number(record.convenience_fee_minor),
      holdTtlSeconds: record.hold_ttl_seconds,
      amenities: amenitiesOf(record),
      imageUrl: record.image_url,
      description: record.description,
      updatedAt: new Date(record.updated_at).toISOString(),
      halls,
      seatCategories,
      access: { canManage: canManage(scope, venueId), roles: rolesAt(scope, venueId) },
    };
  }

  cities(): Promise<AdminCity[]> {
    return this.repo.cities();
  }

  // Halls and layouts -----------------------------------------------------------------------

  private async hallInScope(user: AuthUser, hallId: string, manage = false) {
    const hall = await this.repo.findHall(hallId);
    if (!hall) throw new DomainError('NOT_FOUND', { detail: 'Hall not found.' });
    const scope = await this.scopeOf(user);
    this.assertAccess(scope, hall.venueId, manage);
    return { hall, scope };
  }

  async hall(user: AuthUser, hallId: string): Promise<AdminHallDetail> {
    const { hall, scope } = await this.hallInScope(user, hallId);
    const [venue, seatCategories] = await Promise.all([
      this.repo.findVenue(hall.venueId),
      this.repo.seatCategories(hall.venueId),
    ]);
    const { venueId, ...summary } = hall;
    return {
      ...summary,
      venue: { id: venueId, name: venue!.name, currency: venue!.currency },
      seatCategories,
      canManage: canManage(scope, venueId),
    };
  }

  async layoutVersions(user: AuthUser, hallId: string): Promise<{ items: LayoutVersion[] }> {
    await this.hallInScope(user, hallId);
    return { items: await this.repo.layoutVersions(hallId) };
  }

  async layoutSpec(user: AuthUser, layoutId: string): Promise<LayoutVersionSpec> {
    const stored = await this.repo.layoutSpec(layoutId);
    if (!stored) throw new DomainError('NOT_FOUND', { detail: 'Layout not found.' });
    this.assertAccess(await this.scopeOf(user), stored.venueId);
    const { venueId: _venueId, ...result } = stored;
    return result;
  }

  /** Dry-run validation for the layout editor; saving still re-validates (layouts module). */
  async validateLayout(
    user: AuthUser,
    hallId: string,
    spec: LayoutSpec,
  ): Promise<LayoutValidationReport> {
    const { hall } = await this.hallInScope(user, hallId, true);
    const categories = await this.repo.seatCategories(hall.venueId);
    return validateSpec(
      spec,
      categories.map((c) => c.code),
    );
  }
}
