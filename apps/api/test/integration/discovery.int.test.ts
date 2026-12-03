import type { INestApplication } from '@nestjs/common';
import {
  eventDetailSchema,
  eventShowsResponseSchema,
  pageSchema,
  eventSummarySchema,
  searchResponseSchema,
  showDetailSchema,
  venueDetailSchema,
  venueShowsResponseSchema,
  venueSummarySchema,
} from '@theatre-buddy/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp } from '../helpers/app.js';
import {
  adminApi,
  localDate,
  nextDay,
  publishSimpleLayout,
  userWithRole,
} from '../helpers/catalog-fixtures.js';
import { holdSeatsDirectly } from '../helpers/reservations.js';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database.js';

let db: TestDatabase;
let app: INestApplication;
const ids: Record<string, string> = {};
/** A date a few days ahead in India, so every fixture show is in the future. */
const D = localDate('Asia/Kolkata', 4);
const get = (path: string) => request(app.getHttpServer()).get(`/api/v1${path}`);

const venuePage = pageSchema(venueSummarySchema);
const eventPage = pageSchema(eventSummarySchema);

beforeAll(async () => {
  db = await createTestDatabase();
  app = await bootApp(db.url);
  const admin = adminApi(
    app,
    await userWithRole(app, db.url, 'admin@example.com', 'PLATFORM_ADMIN'),
  );

  ids.pune = await admin.create('/cities', {
    name: 'Pune',
    region: 'Maharashtra',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });
  ids.london = await admin.create('/cities', {
    name: 'London',
    region: 'England',
    countryCode: 'GB',
    timezone: 'Europe/London',
  });
  ids.empty = await admin.create('/cities', {
    name: 'Nowhere',
    region: 'Void',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  });

  const venue = (cityId: string, name: string, extra: object = {}) =>
    admin.create('/venues', {
      cityId,
      name,
      addressLine1: '12 MG Road',
      postalCode: '411001',
      currency: cityId === ids.london ? 'GBP' : 'INR',
      status: 'ACTIVE',
      ...extra,
    });
  ids.galaxy = await venue(ids.pune, 'Galaxy Central', { amenities: ['RECLINERS', 'DOLBY_ATMOS'] });
  ids.orbit = await venue(ids.pune, 'Orbit Screens', { amenities: ['PARKING'] });
  ids.thames = await venue(ids.london, 'Thames Picture House');
  ids.draftVenue = await venue(ids.empty, 'Secret Cinema', { status: 'DRAFT' });

  ids.galaxyAudi1 = await admin.create(`/venues/${ids.galaxy}/halls`, {
    name: 'Audi 1',
    formats: ['2D', 'IMAX'],
  });
  ids.galaxyAudi2 = await admin.create(`/venues/${ids.galaxy}/halls`, {
    name: 'Audi 2',
    formats: ['2D'],
  });
  ids.orbitAudi = await admin.create(`/venues/${ids.orbit}/halls`, {
    name: 'Screen 1',
    formats: ['2D'],
  });
  ids.thamesAudi = await admin.create(`/venues/${ids.thames}/halls`, {
    name: 'Screen A',
    formats: ['2D'],
  });

  const category = (venueId: string, code: string, name: string, sortOrder: number) =>
    admin.create(`/venues/${venueId}/seat-categories`, {
      code,
      name,
      colorHex: '#B4485F',
      sortOrder,
    });
  ids.galaxyRegular = await category(ids.galaxy, 'REGULAR', 'Regular', 1);
  ids.galaxyPremium = await category(ids.galaxy, 'PREMIUM', 'Premium', 2);
  ids.orbitRegular = await category(ids.orbit, 'REGULAR', 'Regular', 1);
  ids.thamesRegular = await category(ids.thames, 'REGULAR', 'Regular', 1);

  await publishSimpleLayout(admin, ids.galaxyAudi1, ['REGULAR', 'PREMIUM']);
  await publishSimpleLayout(admin, ids.galaxyAudi2, ['REGULAR', 'PREMIUM']);
  await publishSimpleLayout(admin, ids.orbitAudi, ['REGULAR']);
  await publishSimpleLayout(admin, ids.thamesAudi, ['REGULAR']);

  const movie = (title: string, language: string, genres: string[], status = 'PUBLISHED') =>
    admin.create('/events', {
      title,
      synopsis: `${title}: a story.`,
      durationMinutes: 100,
      language,
      genres,
      status,
    });
  ids.midnight = await movie('The Midnight Projector', 'English', ['Mystery', 'Drama']);
  ids.lanterns = await movie('Paper Lanterns', 'Hindi', ['Romance']);
  ids.unannounced = await movie('Quiet Reel', 'English', ['Drama']); // only a SCHEDULED show
  ids.draftMovie = await movie('Draft Film', 'English', ['Drama'], 'DRAFT');

  const show = async (
    eventId: string,
    hallId: string,
    startsAt: string,
    prices: [string, number][],
    open = true,
  ) => {
    const id = await admin.create('/shows', {
      eventId,
      hallId,
      startsAt,
      format: '2D',
      prices: prices.map(([categoryId, amountMinor]) => ({ categoryId, amountMinor })),
    });
    if (open) await admin.post(`/shows/${id}/open-sales`).expect(200);
    return id;
  };
  const galaxyPrices: [string, number][] = [
    [ids.galaxyRegular, 25000],
    [ids.galaxyPremium, 40000],
  ];
  // 23:30 in India on D is 18:00 UTC on D; 00:30 on D+1 is 19:00 UTC on D.
  ids.lateShow = await show(ids.midnight, ids.galaxyAudi1, `${D}T23:30:00+05:30`, galaxyPrices);
  ids.afterMidnight = await show(
    ids.midnight,
    ids.galaxyAudi2,
    `${nextDay(D)}T00:30:00+05:30`,
    galaxyPrices,
  );
  ids.orbitShow = await show(ids.lanterns, ids.orbitAudi, `${D}T18:00:00+05:30`, [
    [ids.orbitRegular, 18000],
  ]);
  ids.thamesShow = await show(ids.midnight, ids.thamesAudi, `${D}T19:00:00+00:00`, [
    [ids.thamesRegular, 1200],
  ]);
  ids.scheduledOnly = await show(
    ids.unannounced,
    ids.galaxyAudi1,
    `${nextDay(nextDay(D))}T12:00:00+05:30`,
    galaxyPrices,
    false,
  );
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

describe('cities', () => {
  it('lists only cities with an active theatre', async () => {
    const res = await get('/cities').expect(200);
    expect((res.body as { name: string }[]).map((c) => c.name)).toEqual(['London', 'Pune']);
  });
});

describe('theatres', () => {
  it('lists active theatres only, with halls and the cheapest bookable price', async () => {
    const body = venuePage.parse((await get('/venues').expect(200)).body);
    expect(body.items.map((v) => v.name)).toEqual([
      'Galaxy Central',
      'Orbit Screens',
      'Thames Picture House',
    ]);
    const galaxy = body.items[0]!;
    expect(galaxy.halls.map((h) => h.name)).toEqual(['Audi 1', 'Audi 2']);
    expect(galaxy.halls[0]?.formats).toEqual(['2D', 'IMAX']);
    expect(galaxy.amenities).toEqual(['RECLINERS', 'DOLBY_ATMOS']);
    expect(galaxy.priceFrom).toEqual({ amountMinor: 25000, currency: 'INR' });
  });

  it('finds theatres by prefix and despite typos', async () => {
    const names = async (q: string) =>
      venuePage
        .parse((await get(`/venues?q=${encodeURIComponent(q)}`).expect(200)).body)
        .items.map((v) => v.name);
    expect(await names('gal')).toEqual(['Galaxy Central']);
    expect(await names('galxy')).toEqual(['Galaxy Central']);
    expect(await names('thames pic')).toEqual(['Thames Picture House']);
    expect(await names('zzzz')).toEqual([]);
    expect(await names('***')).toEqual([]); // nothing searchable, no SQL error
  });

  it('filters by city, amenities, movie and date', async () => {
    const names = async (query: string) =>
      venuePage.parse((await get(`/venues?${query}`).expect(200)).body).items.map((v) => v.name);
    expect(await names(`cityId=${ids.london}`)).toEqual(['Thames Picture House']);
    expect(await names('amenities=RECLINERS,DOLBY_ATMOS')).toEqual(['Galaxy Central']);
    expect(await names(`eventId=${ids.lanterns}`)).toEqual(['Orbit Screens']);
    expect(await names(`eventId=${ids.midnight}&date=${D}&cityId=${ids.pune}`)).toEqual([
      'Galaxy Central',
    ]);
    await get('/venues?amenities=HOT_TUB').expect(400);
  });

  it('paginates with an opaque cursor', async () => {
    const first = venuePage.parse((await get('/venues?limit=2').expect(200)).body);
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = venuePage.parse(
      (await get(`/venues?limit=2&cursor=${first.nextCursor}`).expect(200)).body,
    );
    expect(second.items.map((v) => v.name)).toEqual(['Thames Picture House']);
    expect(second.nextCursor).toBeNull();
    await get('/venues?cursor=garbage').expect(400);
  });

  it('shows a theatre by slug or id, but hides drafts', async () => {
    const bySlug = venueDetailSchema.parse(
      (await get('/venues/galaxy-central-pune').expect(200)).body,
    );
    expect(bySlug.seatCategories.map((c) => c.code)).toEqual(['REGULAR', 'PREMIUM']);
    expect(bySlug.currency).toBe('INR');
    await get(`/venues/${ids.galaxy}`).expect(200);
    await get('/venues/secret-cinema-nowhere').expect(404);
    await get('/venues/no-such-place').expect(404);
  });

  it("groups a theatre's show times by movie on a local date", async () => {
    const body = venueShowsResponseSchema.parse(
      (await get(`/venues/galaxy-central-pune/shows?date=${D}`).expect(200)).body,
    );
    expect(body.date).toBe(D);
    expect(body.events.map((e) => e.event.title)).toEqual(['The Midnight Projector']);
    expect(body.events[0]?.shows.map((s) => s.id)).toEqual([ids.lateShow]);
    expect(body.events[0]?.shows[0]?.priceFrom).toEqual({ amountMinor: 25000, currency: 'INR' });
  });
});

describe('movies', () => {
  it('lists published movies that have bookable shows', async () => {
    const titles = eventPage
      .parse((await get('/events').expect(200)).body)
      .items.map((e) => e.title)
      .sort();
    expect(titles).toEqual(['Paper Lanterns', 'The Midnight Projector']);
  });

  it('filters by language, genre, city and search text', async () => {
    const titles = async (query: string) =>
      eventPage.parse((await get(`/events?${query}`).expect(200)).body).items.map((e) => e.title);
    expect(await titles('language=hindi')).toEqual(['Paper Lanterns']);
    expect(await titles('genre=mystery')).toEqual(['The Midnight Projector']);
    expect(await titles(`cityId=${ids.london}`)).toEqual(['The Midnight Projector']);
    expect(await titles('q=midn')).toEqual(['The Midnight Projector']);
    expect(await titles('q=lantrens')).toEqual(['Paper Lanterns']);
  });

  it('shows movie details with the formats on sale; hides drafts', async () => {
    const body = eventDetailSchema.parse(
      (await get('/events/the-midnight-projector').expect(200)).body,
    );
    expect(body.formats).toEqual(['2D']);
    expect(body.genres).toEqual(['Mystery', 'Drama']);
    await get('/events/draft-film').expect(404);
  });

  it("groups show times by theatre using each theatre's own calendar date", async () => {
    const onD = eventShowsResponseSchema.parse(
      (await get(`/events/the-midnight-projector/shows?date=${D}&cityId=${ids.pune}`).expect(200))
        .body,
    );
    expect(onD.venues.map((v) => v.venue.name)).toEqual(['Galaxy Central']);
    expect(onD.venues[0]?.venue).toMatchObject({
      address: { line1: '12 MG Road', postalCode: '411001' },
      amenities: ['RECLINERS', 'DOLBY_ATMOS'],
    });
    // 00:30 the next morning in India is still "D" in UTC, but belongs to D+1 locally.
    expect(onD.venues[0]?.shows.map((s) => s.id)).toEqual([ids.lateShow]);

    const onNext = eventShowsResponseSchema.parse(
      (
        await get(
          `/events/the-midnight-projector/shows?date=${nextDay(D)}&cityId=${ids.pune}`,
        ).expect(200)
      ).body,
    );
    expect(onNext.venues[0]?.shows.map((s) => s.id)).toEqual([ids.afterMidnight]);

    const everywhere = eventShowsResponseSchema.parse(
      (await get(`/events/the-midnight-projector/shows?date=${D}`).expect(200)).body,
    );
    expect(everywhere.venues.map((v) => v.venue.name)).toEqual([
      'Galaxy Central',
      'Thames Picture House',
    ]);
  });
});

describe('show-time availability', () => {
  it('counts sellable and free seats per show from the seat inventory', async () => {
    const shows = async () =>
      eventShowsResponseSchema.parse(
        (await get(`/events/the-midnight-projector/shows?date=${D}&cityId=${ids.pune}`).expect(200))
          .body,
      ).venues[0]!.shows[0]!;
    // The simple layout has 4 rows of 16 seats, all free once sales open.
    expect(await shows()).toMatchObject({ id: ids.lateShow, seatsAvailable: 64, seatsTotal: 64 });

    const client = new pg.Client({ connectionString: db.url });
    await client.connect();
    try {
      const { rows } = await client.query<{ seat_id: string }>(
        'SELECT seat_id FROM show_seats WHERE show_id = $1 ORDER BY seat_id LIMIT 3',
        [ids.lateShow],
      );
      // Two seats held by someone else, one blocked by the theatre (no longer sellable).
      await holdSeatsDirectly(client, ids.lateShow!, [rows[0]!.seat_id, rows[1]!.seat_id]);
      await client.query(
        `UPDATE show_seats SET status = 'BLOCKED' WHERE show_id = $1 AND seat_id = $2`,
        [ids.lateShow, rows[2]!.seat_id],
      );
    } finally {
      await client.end();
    }
    expect(await shows()).toMatchObject({ seatsAvailable: 61, seatsTotal: 63 });

    const venue = venueShowsResponseSchema.parse(
      (await get(`/venues/galaxy-central-pune/shows?date=${D}`).expect(200)).body,
    );
    expect(venue.events[0]?.shows[0]).toMatchObject({ seatsAvailable: 61, seatsTotal: 63 });
  });
});

describe('show page', () => {
  it('returns details and prices in category order', async () => {
    const body = showDetailSchema.parse((await get(`/shows/${ids.lateShow}`).expect(200)).body);
    expect(body).toMatchObject({
      salesOpen: true,
      format: '2D',
      venue: { name: 'Galaxy Central', timezone: 'Asia/Kolkata', currency: 'INR' },
      hall: { name: 'Audi 1' },
      event: { title: 'The Midnight Projector' },
    });
    expect(body.startsAt).toBe(new Date(`${D}T23:30:00+05:30`).toISOString().replace('.000Z', 'Z'));
    expect(body.prices.map((p) => [p.code, p.price.amountMinor])).toEqual([
      ['REGULAR', 25000],
      ['PREMIUM', 40000],
    ]);
  });

  it('hides shows that are not on sale yet, and malformed ids', async () => {
    await get(`/shows/${ids.scheduledOnly}`).expect(404);
    await get('/shows/abc').expect(404);
  });
});

describe('quick search', () => {
  it('returns matching theatres and movies together', async () => {
    const body = searchResponseSchema.parse((await get('/search?q=midnight').expect(200)).body);
    expect(body.events.map((e) => e.title)).toEqual(['The Midnight Projector']);
    expect(body.venues).toEqual([]);
    const both = searchResponseSchema.parse((await get('/search?q=orbit').expect(200)).body);
    expect(both.venues.map((v) => v.name)).toEqual(['Orbit Screens']);
    await get('/search').expect(400);
  });
});
