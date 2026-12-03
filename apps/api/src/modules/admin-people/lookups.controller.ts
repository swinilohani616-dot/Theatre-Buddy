import { Controller, Get, Inject } from '@nestjs/common';
import type { AdminLookups } from '@theatre-buddy/contracts';
import { sql } from 'drizzle-orm';
import { Roles } from '../../platform/auth/decorators.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';

/**
 * Theatre and movie pickers for the people and coupon screens: every theatre and every
 * non-archived movie, including drafts and those not showing yet (unlike the public lists).
 */
@Controller('admin/lookups')
@Roles('PLATFORM_ADMIN')
export class AdminLookupsController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get()
  async lookups(): Promise<AdminLookups> {
    const [venues, events] = await Promise.all([
      this.db.execute(sql`
        SELECT v.id, v.name, c.name AS city_name
        FROM venues v JOIN cities c ON c.id = v.city_id
        ORDER BY c.name, v.name`),
      this.db.execute(sql`
        SELECT id, title, status::text AS status FROM events
        WHERE status <> 'ARCHIVED' ORDER BY title`),
    ]);
    return {
      venues: (venues.rows as { id: string; name: string; city_name: string }[]).map((v) => ({
        id: v.id,
        name: v.name,
        cityName: v.city_name,
      })),
      events: events.rows as { id: string; title: string; status: string }[],
    };
  }
}
