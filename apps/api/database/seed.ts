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
import { loadSnapshot } from './catalog/snapshot.js';
import * as schema from './schema/index.js';
import {
  DAYS_AHEAD,
  DEFAULT_DEMO_PASSWORD,
  DEMO_PASSWORD_ENV,
  DEMO_USERS,
} from './seeds/accounts.js';
import { DEMO_COUPONS } from './seeds/coupons.js';
import { BENGALURU_LAYOUTS, hallLayoutKey } from './seeds/bengaluru-layouts.js';
import { seatPriceMinor } from './seeds/bengaluru-pricing.js';
import { hallDaySchedule, type ScheduleFilm } from './seeds/bengaluru-schedule.js';
import { BENGALURU_VENUES } from './seeds/bengaluru-venues.js';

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

/**
 * Loads the catalog: real Bengaluru cinemas and films from the committed snapshot
 * (seeds/bengaluru-catalog.json, refreshed by `pnpm catalog:import`), with seat layouts built
 * from researched facts and GENERATED show times (no public showtime API exists).
 * Idempotent and additive: existing rows are matched by slug / email / name and left in place,
 * so running it daily simply adds show times for the newest day. `pnpm db:reset` starts over.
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

      const snapshot = loadSnapshot();
      const { city } = snapshot;
      const [cityRow] = await tx
        .insert(cities)
        .values(city)
        .onConflictDoUpdate({ target: cities.slug, set: { name: city.name } })
        .returning({ id: cities.id });
      const cityId = cityRow!.id;

      const filmRows = new Map<string, { id: string } & ScheduleFilm>();
      for (const film of snapshot.films) {
        const fields = {
          title: film.title,
          synopsis: film.synopsis,
          durationMinutes: film.durationMinutes,
          language: film.language,
          certification: film.certification,
          genres: film.genres,
          // Hotlinked from image.tmdb.org when TMDB supplied one; never copied into the repo.
          posterUrl: film.posterUrl,
          releaseDate: film.releaseDate,
        };
        const [row] = await tx
          .insert(events)
          .values({ ...fields, slug: film.slug, status: 'PUBLISHED' })
          .onConflictDoUpdate({ target: events.slug, set: { ...fields, status: 'PUBLISHED' } })
          .returning({ id: events.id });
        filmRows.set(film.slug, {
          id: row!.id,
          slug: film.slug,
          durationMinutes: film.durationMinutes,
          showFormats: film.showFormats,
        });
      }

      let hallCount = 0;
      let layoutsCreated = 0;
      const hallLayouts: { layoutId: string; houseSeats: string[] }[] = [];
      let showsCreated = 0;
      let hallIndex = 0;
      for (const venue of BENGALURU_VENUES) {
        const cinema = snapshot.cinemas.find((c) => c.id === venue.cinemaId);
        if (!cinema) throw new Error(`Cinema ${venue.cinemaId} is missing from the snapshot`);
        const fields = {
          name: cinema.name,
          slug: cinema.slug,
          venueType: venue.venueType,
          addressLine1: cinema.addressLine1,
          postalCode: cinema.postalCode,
          latitude: cinema.latitude,
          longitude: cinema.longitude,
          amenities: cinema.amenities,
          description: venue.description,
        };
        const [venueRow] = await tx
          .insert(venues)
          .values({
            ...fields,
            cityId,
            timezone: city.timezone,
            currency: 'INR',
            // Indian ticket prices are shown GST-inclusive, so no tax is added on top; the
            // booking fee is ₹30 + 18 % GST (typical ₹25–45 per ticket, assumed).
            taxRateBps: 0,
            convenienceFeeMinor: 3540,
            status: 'ACTIVE',
          })
          .onConflictDoUpdate({
            target: venues.slug,
            // Keep catalog copy in sync with the snapshot on every run.
            set: {
              status: 'ACTIVE',
              name: fields.name,
              description: fields.description,
              amenities: fields.amenities,
              addressLine1: fields.addressLine1,
              postalCode: fields.postalCode,
              latitude: fields.latitude,
              longitude: fields.longitude,
            },
          })
          .returning({ id: venues.id });
        const venueId = venueRow!.id;

        if (venue.managed) {
          await tx
            .insert(venueStaffRoles)
            .values({
              userId: userIds.get('manager@theatrebuddy.test')!,
              venueId,
              role: 'VENUE_MANAGER',
            })
            .onConflictDoNothing();
        }

        const categoryIds = new Map<string, string>();
        for (const [sortOrder, category] of venue.classes.entries()) {
          const [row] = await tx
            .insert(seatCategories)
            .values({ ...category, venueId, sortOrder })
            .onConflictDoUpdate({
              target: [seatCategories.venueId, seatCategories.code],
              set: { name: category.name },
            })
            .returning({ id: seatCategories.id });
          categoryIds.set(category.code, row!.id);
        }

        for (const hallDef of venue.halls) {
          const [hallRow] = await tx
            .insert(halls)
            .values({ name: hallDef.name, formats: hallDef.formats, venueId })
            .onConflictDoUpdate({ target: [halls.venueId, halls.name], set: { status: 'ACTIVE' } })
            .returning({ id: halls.id, activeLayoutId: halls.activeLayoutId });
          hallCount += 1;

          // Each hall gets its published seat layout once.
          const hallLayout = BENGALURU_LAYOUTS[hallLayoutKey(venue.cinemaId, hallDef.name)];
          if (!hallLayout) throw new Error(`No layout for ${venue.cinemaId}/${hallDef.name}`);
          let layoutId = hallRow!.activeLayoutId;
          if (!layoutId) {
            const created = await createLayoutVersion(tx, {
              hallId: hallRow!.id,
              venueId,
              spec: layoutSpecSchema.parse(hallLayout.spec),
              createdBy: userIds.get('admin@theatrebuddy.test')!,
            });
            await publishLayout(tx, created.id);
            layoutId = created.id;
            layoutsCreated += 1;
          }
          hallLayouts.push({ layoutId, houseSeats: hallLayout.houseSeats });

          const scheduleHall = {
            formats: hallDef.formats,
            programme: hallDef.programme,
            singleScreen: venue.singleScreen,
          };
          for (let day = 0; day < DAYS_AHEAD; day++) {
            const date = localDate(city.timezone, day, now);
            for (const slot of hallDaySchedule(scheduleHall, filmRows, hallIndex, day)) {
              const film = filmRows.get(slot.filmSlug)!;
              const startsAt = sql`(${date}::date + ${slot.time}::time) AT TIME ZONE ${city.timezone}`;
              // ON CONFLICT DO NOTHING also covers the hall-overlap exclusion constraint,
              // so re-running the seed never duplicates a show.
              const [created] = await tx
                .insert(shows)
                .values({
                  eventId: film.id,
                  hallId: hallRow!.id,
                  startsAt,
                  endsAt: sql`${startsAt} + make_interval(mins => ${film.durationMinutes})`,
                  format: slot.format,
                  layoutId,
                  status: 'ON_SALE',
                })
                .onConflictDoNothing()
                .returning({ id: shows.id, startsAt: shows.startsAt });
              if (!created) continue;
              if (created.startsAt.getTime() <= now.getTime() + 30 * 60_000) {
                // Already started (or about to): not useful as catalog data.
                await tx.delete(shows).where(and(eq(shows.id, created.id)));
                continue;
              }
              // Only the classes this hall's layout uses are priced, so "from" prices are real.
              await tx.insert(showCategoryPrices).values(
                Object.entries(hallDef.prices).map(([code, band]) => ({
                  showId: created.id,
                  categoryId: categoryIds.get(code)!,
                  priceMinor: seatPriceMinor(band, {
                    date,
                    time: slot.time,
                    dynamicPricing: !venue.singleScreen,
                  }),
                  currency: 'INR',
                })),
              );
              showsCreated += 1;
            }
          }
          hallIndex += 1;
        }
      }

      // Seat inventory for every on-sale show (including shows from earlier runs that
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
            // Phase 8B: a blocked seat carries its reason (shown in the admin seat monitor).
            await tx.execute(sql`
              INSERT INTO show_seat_blocks (show_id, seat_id, reason, note)
              SELECT ss.show_id, ss.seat_id, 'HOUSE_SEAT', 'Held back by the theatre'
              FROM show_seats ss
              WHERE ss.show_id = ${show.id} AND ss.status = 'BLOCKED'
              ON CONFLICT DO NOTHING`);
          }
        }
      }

      // Demo coupons for trying checkout (Phase 7b); left unchanged if they already exist.
      await tx.insert(coupons).values(DEMO_COUPONS).onConflictDoNothing({ target: coupons.code });

      return {
        users: DEMO_USERS.length,
        cities: 1,
        venues: BENGALURU_VENUES.length,
        halls: hallCount,
        movies: snapshot.films.length,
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
    console.error('Refusing to load catalog and demo accounts into a production database.');
    process.exit(1);
  }
  const password = process.env[DEMO_PASSWORD_ENV] ?? DEFAULT_DEMO_PASSWORD;
  runSeed(config.database.url, password)
    .then((summary) => {
      console.log(
        'Bengaluru catalog loaded (real cinemas and films; generated show times):',
        summary,
      );
      console.log(
        `Demo accounts (password "${password}"): ${DEMO_USERS.map((u) => u.email).join(', ')}`,
      );
    })
    .catch((error: unknown) => {
      console.error('Seeding failed:', error);
      process.exitCode = 1;
    });
}
