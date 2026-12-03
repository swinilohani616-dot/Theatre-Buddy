import { pathToFileURL } from 'node:url';
import { hash } from '@node-rs/argon2';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { layoutSpecSchema } from '@theatre-buddy/contracts';
import {
  createLayoutVersion,
  materializeShowSeats,
  publishLayout,
} from '../src/modules/layouts/layout-store.js';
import { loadConfig } from '../src/platform/config/load-config.js';
import * as schema from './schema/index.js';
import {
  DAYS_AHEAD,
  DEFAULT_DEMO_PASSWORD,
  DEMO_COUPONS,
  DEMO_CITIES,
  DEMO_MOVIES,
  DEMO_PASSWORD_ENV,
  DEMO_USERS,
  DEMO_VENUES,
  SHOW_TIMES,
} from './seeds/demo-data.js';
import { DEMO_LAYOUTS, demoLayoutKey } from './seeds/demo-layouts.js';

const {
  cities,
  coupons,
  events,
  halls,
  seatCategories,
  showCategoryPrices,
  shows,
  users,
  venueStaffRoles,
  venues,
} = schema;

export interface SeedSummary {
  users: number;
  cities: number;
  venues: number;
  halls: number;
  movies: number;
  layoutsCreated: number;
  showsCreated: number;
}

function localDate(timeZone: string, daysAhead: number, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now.getTime() + daysAhead * 86_400_000));
}

/** Evening shows cost 20% more; prices are rounded to whole rupees. */
function priceFor(basePrice: number, time: string): number {
  const evening = time >= '17:00';
  return Math.round((evening ? basePrice * 1.2 : basePrice) / 100) * 100;
}

/**
 * Loads the demo catalog. Idempotent: existing rows are matched by slug / email / name and
 * left in place, so running it daily simply adds show times for the newest day.
 */
export async function runSeed(
  databaseUrl: string,
  password: string,
  now = new Date(),
): Promise<SeedSummary> {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  const passwordHash = await hash(password, {
    algorithm: 2,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  });

  try {
    return await db.transaction(async (tx) => {
      const userIds = new Map<string, string>();
      for (const user of DEMO_USERS) {
        const [row] = await tx
          .insert(users)
          .values({ ...user, passwordHash })
          .onConflictDoUpdate({
            target: users.email,
            set: { role: user.role, fullName: user.fullName },
          })
          .returning({ id: users.id });
        userIds.set(user.email, row!.id);
      }

      const cityIds = new Map<string, { id: string; timezone: string }>();
      for (const city of DEMO_CITIES) {
        const [row] = await tx
          .insert(cities)
          .values(city)
          .onConflictDoUpdate({ target: cities.slug, set: { name: city.name } })
          .returning({ id: cities.id });
        cityIds.set(city.slug, { id: row!.id, timezone: city.timezone });
      }

      const movieRows: { id: string; durationMinutes: number }[] = [];
      for (const movie of DEMO_MOVIES) {
        const { releasedDaysAgo, ...fields } = movie;
        const releaseDate = localDate('Asia/Kolkata', -releasedDaysAgo, now);
        const [row] = await tx
          .insert(events)
          .values({
            ...fields,
            posterUrl: `/posters/${movie.slug}.svg`,
            releaseDate,
            status: 'PUBLISHED',
          })
          .onConflictDoUpdate({ target: events.slug, set: { status: 'PUBLISHED' } })
          .returning({ id: events.id, durationMinutes: events.durationMinutes });
        movieRows.push(row!);
      }

      let hallCount = 0;
      let layoutsCreated = 0;
      const hallLayouts: { layoutId: string; houseSeats: string[] }[] = [];
      let showsCreated = 0;
      for (const [venueIndex, venue] of DEMO_VENUES.entries()) {
        const city = cityIds.get(venue.citySlug)!;
        const { halls: hallDefs, categories, citySlug: _city, managed, ...fields } = venue;
        const [venueRow] = await tx
          .insert(venues)
          .values({
            ...fields,
            cityId: city.id,
            timezone: city.timezone,
            currency: 'INR',
            taxRateBps: 1800,
            convenienceFeeMinor: 3000,
            status: 'ACTIVE',
          })
          .onConflictDoUpdate({
            target: venues.slug,
            // Keep demo copy in sync with demo-data.ts on every run.
            set: {
              status: 'ACTIVE',
              name: fields.name,
              description: fields.description,
              amenities: fields.amenities,
            },
          })
          .returning({ id: venues.id });
        const venueId = venueRow!.id;

        if (managed) {
          await tx
            .insert(venueStaffRoles)
            .values({
              userId: userIds.get('manager@theatrebuddy.test')!,
              venueId,
              role: 'VENUE_MANAGER',
            })
            .onConflictDoNothing();
        }

        const categoryRows: { id: string; basePrice: number }[] = [];
        for (const [sortOrder, category] of categories.entries()) {
          const { basePrice, ...categoryFields } = category;
          const [row] = await tx
            .insert(seatCategories)
            .values({ ...categoryFields, venueId, sortOrder })
            .onConflictDoUpdate({
              target: [seatCategories.venueId, seatCategories.code],
              set: { name: category.name },
            })
            .returning({ id: seatCategories.id });
          categoryRows.push({ id: row!.id, basePrice });
        }

        for (const [hallIndex, hallDef] of hallDefs.entries()) {
          const [hallRow] = await tx
            .insert(halls)
            .values({ ...hallDef, venueId })
            .onConflictDoUpdate({ target: [halls.venueId, halls.name], set: { status: 'ACTIVE' } })
            .returning({ id: halls.id, activeLayoutId: halls.activeLayoutId });
          hallCount += 1;

          // Each demo hall gets its published seat layout once.
          const demoLayout = DEMO_LAYOUTS[demoLayoutKey(venue.slug, hallDef.name)]!;
          let layoutId = hallRow!.activeLayoutId;
          if (!layoutId) {
            const created = await createLayoutVersion(tx, {
              hallId: hallRow!.id,
              venueId,
              spec: layoutSpecSchema.parse(demoLayout.spec),
              createdBy: userIds.get('admin@theatrebuddy.test')!,
            });
            await publishLayout(tx, created.id);
            layoutId = created.id;
            layoutsCreated += 1;
          }
          hallLayouts.push({ layoutId, houseSeats: demoLayout.houseSeats });

          for (let day = 0; day < DAYS_AHEAD; day++) {
            const date = localDate(city.timezone, day, now);
            for (const [timeIndex, time] of SHOW_TIMES.entries()) {
              // Rotate movies across days, halls and times so every theatre has variety.
              const movie =
                movieRows[(day + venueIndex * 3 + hallIndex * 2 + timeIndex) % movieRows.length]!;
              const format = hallDef.formats.includes('IMAX') && time >= '17:00' ? 'IMAX' : '2D';
              const startsAt = sql`(${date}::date + ${time}::time) AT TIME ZONE ${city.timezone}`;
              // ON CONFLICT DO NOTHING also covers the hall-overlap exclusion constraint,
              // so re-running the seed never duplicates a show.
              const [created] = await tx
                .insert(shows)
                .values({
                  eventId: movie.id,
                  hallId: hallRow!.id,
                  startsAt,
                  endsAt: sql`${startsAt} + make_interval(mins => ${movie.durationMinutes})`,
                  format,
                  layoutId,
                  status: 'ON_SALE',
                })
                .onConflictDoNothing()
                .returning({ id: shows.id, startsAt: shows.startsAt });
              if (!created) continue;
              if (created.startsAt.getTime() <= now.getTime() + 30 * 60_000) {
                // Already started (or about to): not useful as demo data.
                await tx.delete(shows).where(and(eq(shows.id, created.id)));
                continue;
              }
              await tx.insert(showCategoryPrices).values(
                categoryRows.map((c) => ({
                  showId: created.id,
                  categoryId: c.id,
                  priceMinor: priceFor(c.basePrice, time),
                  currency: 'INR',
                })),
              );
              showsCreated += 1;
            }
          }
        }
      }

      // Seat inventory for every on-sale demo show (including shows from earlier runs that
      // predate layouts), with each hall's house seats held back.
      for (const { layoutId, houseSeats } of hallLayouts) {
        await tx.execute(sql`
          UPDATE shows s SET layout_id = ${layoutId}
          FROM halls h WHERE h.id = s.hall_id AND h.active_layout_id = ${layoutId} AND s.layout_id IS NULL`);
        const onSale = await tx
          .select({ id: shows.id })
          .from(shows)
          .where(and(eq(shows.layoutId, layoutId), eq(shows.status, 'ON_SALE')));
        for (const show of onSale) {
          await materializeShowSeats(tx, show.id, layoutId);
          if (houseSeats.length) {
            await tx.execute(sql`
              UPDATE show_seats ss SET status = 'BLOCKED'
              FROM seats st
              WHERE ss.show_id = ${show.id} AND ss.seat_id = st.id AND ss.status = 'AVAILABLE'
                AND st.display_label IN (${sql.join(
                  houseSeats.map((label) => sql`${label}`),
                  sql`, `,
                )})`);
          }
        }
      }

      // Demo coupons for trying checkout (Phase 7b); left unchanged if they already exist.
      await tx.insert(coupons).values(DEMO_COUPONS).onConflictDoNothing({ target: coupons.code });

      return {
        users: DEMO_USERS.length,
        cities: DEMO_CITIES.length,
        venues: DEMO_VENUES.length,
        halls: hallCount,
        movies: DEMO_MOVIES.length,
        layoutsCreated,
        showsCreated,
      };
    });
  } finally {
    await pool.end();
  }
}

// CLI entry point: `pnpm db:seed`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig(process.env);
  if (config.isProduction) {
    console.error('Refusing to load demo data into a production database.');
    process.exit(1);
  }
  const password = process.env[DEMO_PASSWORD_ENV] ?? DEFAULT_DEMO_PASSWORD;
  runSeed(config.database.url, password)
    .then((summary) => {
      console.log('Demo data loaded:', summary);
      console.log(
        `Demo accounts (password "${password}"): ${DEMO_USERS.map((u) => u.email).join(', ')}`,
      );
    })
    .catch((error: unknown) => {
      console.error('Seeding failed:', error);
      process.exitCode = 1;
    });
}
