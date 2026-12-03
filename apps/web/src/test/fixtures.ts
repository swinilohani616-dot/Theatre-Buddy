import type {
  City,
  EventDetail,
  EventSummary,
  ShowDetail,
  User,
  VenueSummary,
} from '@theatre-buddy/contracts';

export const PUNE: City = {
  id: '0190f0a0-0000-7000-8000-00000000c001',
  slug: 'pune',
  name: 'Pune',
  region: 'Maharashtra',
  countryCode: 'IN',
  timezone: 'Asia/Kolkata',
};

export const USER: User = {
  id: '0190f0a0-0000-7000-8000-00000000u001',
  email: 'asha@example.com',
  fullName: 'Asha Rao',
  phone: null,
  role: 'CUSTOMER',
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const MOVIE: EventSummary = {
  id: '0190f0a0-0000-7000-8000-00000000e001',
  slug: 'the-midnight-projector',
  eventType: 'MOVIE',
  title: 'The Midnight Projector',
  durationMinutes: 128,
  language: 'English',
  certification: 'UA13+',
  genres: ['Mystery'],
  posterUrl: '/posters/the-midnight-projector.svg',
  releaseDate: '2026-11-20',
};

export const MOVIE_DETAIL: EventDetail = {
  ...MOVIE,
  synopsis: 'A projectionist finds a reel that plays tomorrow.',
  formats: ['2D', 'IMAX'],
};

export const VENUE: VenueSummary = {
  id: '0190f0a0-0000-7000-8000-00000000v001',
  slug: 'galaxy-central-pune',
  name: 'Galaxy Central',
  venueType: 'CINEMA',
  city: { id: PUNE.id, name: 'Pune' },
  address: { line1: '18 Demo Market Road', line2: null, postalCode: '411005' },
  location: null,
  timezone: 'Asia/Kolkata',
  amenities: ['RECLINERS', 'DOLBY_ATMOS'],
  imageUrl: null,
  halls: [{ id: 'h1', name: 'Audi 1', formats: ['2D'] }],
  priceFrom: { amountMinor: 22000, currency: 'INR' },
};

export const SHOW_ID = '0190f0a0-0000-7000-8000-00000000s001';

export const SHOW: ShowDetail = {
  id: SHOW_ID,
  status: 'ON_SALE',
  // 18:00 UTC is 11:30 pm in India.
  startsAt: '2026-12-20T18:00:00Z',
  endsAt: '2026-12-20T20:08:00Z',
  format: '2D',
  salesOpen: true,
  event: MOVIE,
  venue: {
    id: VENUE.id,
    slug: VENUE.slug,
    name: VENUE.name,
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    city: { id: PUNE.id, name: 'Pune' },
  },
  hall: { id: 'h1', name: 'Audi 1' },
  layoutId: null,
  prices: [
    {
      id: 'c1',
      code: 'REGULAR',
      name: 'Regular',
      colorHex: '#B9B0C4',
      price: { amountMinor: 22000, currency: 'INR' },
    },
    {
      id: 'c2',
      code: 'RECLINER',
      name: 'Recliner',
      colorHex: '#4FA8A0',
      price: { amountMinor: 55000, currency: 'INR' },
    },
  ],
};

export const page = <T>(items: T[]) => ({ items, nextCursor: null });
