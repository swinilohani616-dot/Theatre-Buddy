import type { AdminOperationsOptions } from '@theatre-buddy/contracts';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import type { VenueScope } from './venue-scope.js';

/** Theatres (with halls and seat categories) and films for the admin forms and filters. */
export async function loadOptions(
  db: Queryable,
  scope: VenueScope,
): Promise<AdminOperationsOptions> {
  const venueIds = scope.venueIds;
  const { rows: venues } = await db.query<{
    id: string;
    name: string;
    timezone: string;
    currency: string;
    halls: AdminOperationsOptions['venues'][number]['halls'];
    categories: AdminOperationsOptions['venues'][number]['categories'];
  }>(
    `SELECT v.id, v.name, v.timezone, v.currency,
            coalesce((SELECT json_agg(json_build_object(
                        'id', h.id, 'name', h.name, 'formats', h.formats,
                        'active', h.status = 'ACTIVE', 'hasLayout', h.active_layout_id IS NOT NULL)
                      ORDER BY h.name)
                      FROM halls h WHERE h.venue_id = v.id), '[]') AS halls,
            coalesce((SELECT json_agg(json_build_object(
                        'id', c.id, 'code', c.code, 'name', c.name, 'colorHex', c.color_hex)
                      ORDER BY c.sort_order, c.name)
                      FROM seat_categories c WHERE c.venue_id = v.id), '[]') AS categories
     FROM venues v
     WHERE $1::uuid[] IS NULL OR v.id = ANY($1::uuid[])
     ORDER BY v.name`,
    [venueIds],
  );
  const { rows: events } = await db.query<{
    id: string;
    title: string;
    duration_minutes: number;
    status: string;
  }>(
    `SELECT id, title, duration_minutes, status::text AS status FROM events
     WHERE status <> 'ARCHIVED' ORDER BY title`,
  );
  return {
    venues: venues.map((v) => ({ ...v, canManage: scope.canManage(v.id) })),
    events: events.map((e) => ({
      id: e.id,
      title: e.title,
      durationMinutes: e.duration_minutes,
      status: e.status,
    })),
  };
}
