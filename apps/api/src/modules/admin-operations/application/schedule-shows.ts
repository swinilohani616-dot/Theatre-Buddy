import {
  MAX_SCHEDULE_OCCURRENCES,
  type ScheduleShowsRequest,
  type ScheduleShowsResponse,
  type SchedulePreviewResponse,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import { isPgError, PG } from '../../../platform/database/pg-errors.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Actor } from '../../audit/audit.service.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import {
  classifyOccurrences,
  expandRecurrence,
  TURNAROUND_MINUTES,
  type ClassifiedOccurrence,
} from '../domain/recurrence.js';
import { recordAudit } from '../infrastructure/audit-sql.js';
import { iso } from '../infrastructure/cursor.js';
import type { VenueScope } from './venue-scope.js';

interface Target {
  hall: {
    id: string;
    venueId: string;
    timezone: string;
    currency: string;
    activeLayoutId: string | null;
  };
  event: { id: string; title: string; durationMinutes: number };
}

const invalid = (path: string, message: string) =>
  new DomainError('VALIDATION_FAILED', { fields: [{ path, message }] });

/** Loads and checks the hall (active, format supported, managed by the caller) and the film. */
async function loadTarget(
  db: Queryable,
  scope: VenueScope,
  input: ScheduleShowsRequest,
): Promise<Target> {
  const { rows: halls } = await db.query<{
    id: string;
    venue_id: string;
    timezone: string;
    currency: string;
    status: string;
    formats: string[];
    active_layout_id: string | null;
  }>(
    `SELECT h.id, h.venue_id, v.timezone, v.currency, h.status::text AS status,
            h.formats::text[] AS formats, h.active_layout_id
     FROM halls h JOIN venues v ON v.id = h.venue_id WHERE h.id = $1`,
    [input.hallId],
  );
  const hall = halls[0];
  if (!hall) throw invalid('hallId', 'Hall not found');
  scope.assertCanManage(hall.venue_id);
  if (hall.status !== 'ACTIVE') throw invalid('hallId', 'This hall is not active');
  if (!hall.formats.includes(input.format)) {
    throw invalid('format', `This hall supports ${hall.formats.join(', ')}`);
  }
  const { rows: events } = await db.query<{
    id: string;
    title: string;
    duration_minutes: number;
    status: string;
  }>(`SELECT id, title, duration_minutes, status::text AS status FROM events WHERE id = $1`, [
    input.eventId,
  ]);
  const event = events[0];
  if (!event || event.status === 'ARCHIVED') throw invalid('eventId', 'Movie not found');
  return {
    hall: {
      id: hall.id,
      venueId: hall.venue_id,
      timezone: hall.timezone,
      currency: hall.currency,
      activeLayoutId: hall.active_layout_id,
    },
    event: { id: event.id, title: event.title, durationMinutes: event.duration_minutes },
  };
}

/**
 * Expands the recurrence in the theatre's time zone and checks every occurrence against the
 * hall's live shows and the database clock.
 */
async function plan(
  db: Queryable,
  target: Target,
  input: ScheduleShowsRequest,
): Promise<ClassifiedOccurrence[]> {
  const occurrences = expandRecurrence({
    startDate: input.startDate,
    endDate: input.endDate,
    times: input.times,
    daysOfWeek: input.daysOfWeek,
    timeZone: target.hall.timezone,
    durationMinutes: target.event.durationMinutes,
  });
  if (occurrences.length > MAX_SCHEDULE_OCCURRENCES) {
    throw invalid(
      'times',
      `That makes ${occurrences.length} shows; schedule at most ${MAX_SCHEDULE_OCCURRENCES} at once`,
    );
  }
  if (occurrences.length === 0) return [];
  const from = occurrences[0]!.startsAt;
  const to = occurrences[occurrences.length - 1]!.endsAt;
  const { rows } = await db.query<{
    id: string;
    title: string;
    starts_at: Date;
    ends_at: Date;
  }>(
    `SELECT s.id, e.title, s.starts_at, s.ends_at
     FROM shows s JOIN events e ON e.id = s.event_id
     WHERE s.hall_id = $1 AND s.status <> 'CANCELLED'
       AND s.starts_at < $3::timestamptz + make_interval(mins => $4)
       AND s.ends_at + make_interval(mins => $4) > $2::timestamptz
     ORDER BY s.starts_at`,
    [target.hall.id, from, to, TURNAROUND_MINUTES],
  );
  const { rows: clock } = await db.query<{ now: Date }>(`SELECT now() AS now`);
  return classifyOccurrences(
    occurrences,
    rows.map((r) => ({
      showId: r.id,
      eventTitle: r.title,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
    })),
    clock[0]!.now,
  );
}

/** POST /admin/shows/schedule/preview: what would be created and what clashes. Writes nothing. */
export async function previewSchedule(
  db: Queryable,
  scope: VenueScope,
  input: ScheduleShowsRequest,
): Promise<SchedulePreviewResponse> {
  const target = await loadTarget(db, scope, input);
  const occurrences = await plan(db, target, input);
  return {
    timezone: target.hall.timezone,
    occurrences: occurrences.map((o) => ({
      startsAt: iso(o.startsAt),
      endsAt: iso(o.endsAt),
      localDate: o.localDate,
      localTime: o.localTime,
      skipReason: o.skipReason,
      clashesWith: o.clashesWith && {
        showId: o.clashesWith.showId,
        eventTitle: o.clashesWith.eventTitle,
        startsAt: iso(o.clashesWith.startsAt),
      },
    })),
    createCount: occurrences.filter((o) => o.skipReason === null).length,
    skipCount: occurrences.filter((o) => o.skipReason !== null).length,
  };
}

/**
 * POST /admin/shows/schedule: creates every occurrence that does not clash, in one
 * transaction. Each insert runs in a savepoint, so a show that a concurrent scheduler put in
 * the hall meanwhile (the exclusion constraint fires) is skipped instead of failing the batch.
 * Every created show is audited.
 */
export async function scheduleShows(
  pool: pg.Pool,
  scope: VenueScope,
  actor: Actor,
  input: ScheduleShowsRequest,
): Promise<ScheduleShowsResponse> {
  const target = await loadTarget(pool, scope, input);
  const prices = input.prices ?? [];
  await assertCategoriesOfVenue(
    pool,
    target.hall.venueId,
    prices.map((p) => p.categoryId),
  );
  const occurrences = await plan(pool, target, input);
  const result: ScheduleShowsResponse = {
    created: [],
    skipped: occurrences.flatMap((o) =>
      o.skipReason ? [{ startsAt: iso(o.startsAt), reason: o.skipReason }] : [],
    ),
  };
  const batch = { startDate: input.startDate, endDate: input.endDate, times: input.times };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const occurrence of occurrences.filter((o) => o.skipReason === null)) {
      await client.query('SAVEPOINT occurrence');
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO shows (event_id, hall_id, starts_at, ends_at, format, layout_id)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            target.event.id,
            target.hall.id,
            occurrence.startsAt,
            occurrence.endsAt,
            input.format,
            target.hall.activeLayoutId,
          ],
        );
        await client.query('RELEASE SAVEPOINT occurrence');
        const showId = rows[0]!.id;
        if (prices.length > 0) {
          await client.query(
            `INSERT INTO show_category_prices (show_id, category_id, price_minor, currency)
             SELECT $1, p.category_id, p.price, $2
             FROM jsonb_to_recordset($3::jsonb) AS p(category_id uuid, price bigint)`,
            [
              showId,
              target.hall.currency,
              JSON.stringify(
                prices.map((p) => ({ category_id: p.categoryId, price: p.amountMinor })),
              ),
            ],
          );
        }
        await recordAudit(client, actor, {
          action: 'show.create',
          entityType: 'show',
          entityId: showId,
          after: {
            eventId: target.event.id,
            hallId: target.hall.id,
            startsAt: iso(occurrence.startsAt),
            endsAt: iso(occurrence.endsAt),
            format: input.format,
            prices,
            recurrence: batch,
          },
        });
        result.created.push({ showId, startsAt: iso(occurrence.startsAt) });
      } catch (error) {
        if (!isPgError(error, PG.EXCLUSION_VIOLATION, 'shows_no_overlap')) throw error;
        await client.query('ROLLBACK TO SAVEPOINT occurrence');
        result.skipped.push({ startsAt: iso(occurrence.startsAt), reason: 'HALL_OVERLAP' });
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  result.skipped.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return result;
}

/** Every category must be one of this theatre's (docs/03 §5). */
export async function assertCategoriesOfVenue(
  db: Queryable,
  venueId: string,
  categoryIds: readonly string[],
): Promise<void> {
  if (categoryIds.length === 0) return;
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM seat_categories WHERE venue_id = $1 AND id = ANY($2::uuid[])`,
    [venueId, categoryIds],
  );
  if (rows[0]!.n !== new Set(categoryIds).size) {
    throw invalid('prices', 'Every category must belong to this theatre');
  }
}
