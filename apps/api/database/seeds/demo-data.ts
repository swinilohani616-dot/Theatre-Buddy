/**
 * DEMO DATA. Fictional theatres and movies for local development and demos.
 * Every name, address and film here is invented. Poster artwork is original
 * (apps/web/public/posters) and contains no third-party material.
 */
import type { Amenity, ShowFormat } from '@theatre-buddy/contracts';

export const DEMO_PASSWORD_ENV = 'SEED_DEMO_PASSWORD';
export const DEFAULT_DEMO_PASSWORD = 'demo-velvet-seats';

export const DEMO_USERS = [
  { email: 'admin@theatrebuddy.test', fullName: 'Demo Admin', role: 'PLATFORM_ADMIN' as const },
  { email: 'manager@theatrebuddy.test', fullName: 'Demo Manager', role: 'STAFF' as const },
  { email: 'asha@theatrebuddy.test', fullName: 'Asha Rao (demo)', role: 'CUSTOMER' as const },
];

export const DEMO_CITIES = [
  {
    slug: 'pune',
    name: 'Pune',
    region: 'Maharashtra',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  },
  {
    slug: 'bengaluru',
    name: 'Bengaluru',
    region: 'Karnataka',
    countryCode: 'IN',
    timezone: 'Asia/Kolkata',
  },
];

interface DemoHall {
  name: string;
  formats: ShowFormat[];
}
interface DemoCategory {
  code: string;
  name: string;
  colorHex: string;
  /** Base price in paise; evening shows add 20%. */
  basePrice: number;
}

export interface DemoVenue {
  slug: string;
  citySlug: string;
  name: string;
  addressLine1: string;
  postalCode: string;
  latitude: number;
  longitude: number;
  amenities: Amenity[];
  description: string;
  halls: DemoHall[];
  categories: DemoCategory[];
  /** Manager demo account manages this theatre. */
  managed?: boolean;
}

const REGULAR = { code: 'REGULAR', name: 'Regular', colorHex: '#B9B0C4' };
const PREMIUM = { code: 'PREMIUM', name: 'Premium', colorHex: '#B4485F' };
const RECLINER = { code: 'RECLINER', name: 'Recliner', colorHex: '#4FA8A0' };

export const DEMO_VENUES: DemoVenue[] = [
  {
    slug: 'galaxy-central-pune',
    citySlug: 'pune',
    name: 'Galaxy Central',
    addressLine1: '18 Demo Market Road, Shivajinagar',
    postalCode: '411005',
    latitude: 18.5308,
    longitude: 73.8475,
    amenities: ['RECLINERS', 'DOLBY_ATMOS', 'IMAX', 'WHEELCHAIR_ACCESS', 'FOOD_COURT'],
    description: 'A two-screen demo cinema with an IMAX hall and recliner seating.',
    halls: [
      { name: 'Audi 1 IMAX', formats: ['2D', '3D', 'IMAX'] },
      { name: 'Audi 2', formats: ['2D', '3D'] },
    ],
    categories: [
      { ...REGULAR, basePrice: 22000 },
      { ...PREMIUM, basePrice: 32000 },
      { ...RECLINER, basePrice: 55000 },
    ],
    managed: true,
  },
  {
    slug: 'orbit-screens-pune',
    citySlug: 'pune',
    name: 'Orbit Screens',
    addressLine1: '4 Demo Lane, Kothrud',
    postalCode: '411038',
    latitude: 18.5074,
    longitude: 73.8077,
    amenities: ['PARKING', 'WHEELCHAIR_ACCESS', 'HEARING_LOOP'],
    description: 'A neighbourhood cinema with two cosy screens.',
    halls: [
      { name: 'Screen 1', formats: ['2D'] },
      { name: 'Screen 2', formats: ['2D'] },
    ],
    categories: [
      { ...REGULAR, basePrice: 16000 },
      { ...PREMIUM, basePrice: 24000 },
    ],
  },
  {
    slug: 'lakeside-cinemas-bengaluru',
    citySlug: 'bengaluru',
    name: 'Lakeside Cinemas',
    addressLine1: '77 Demo Lake View, Indiranagar',
    postalCode: '560038',
    latitude: 12.9784,
    longitude: 77.6408,
    amenities: ['DOLBY_ATMOS', 'RECLINERS', 'PARKING', 'FOOD_COURT'],
    description: 'Lakeside views, Dolby Atmos sound and a full recliner hall.',
    halls: [
      { name: 'Atmos Hall', formats: ['2D', '3D'] },
      { name: 'Recliner Hall', formats: ['2D'] },
    ],
    categories: [
      { ...REGULAR, basePrice: 20000 },
      { ...PREMIUM, basePrice: 30000 },
      { ...RECLINER, basePrice: 50000 },
    ],
  },
  {
    slug: 'the-lantern-theatre-bengaluru',
    citySlug: 'bengaluru',
    name: 'The Lantern Theatre',
    addressLine1: '9 Demo Heritage Street, Basavanagudi',
    postalCode: '560004',
    latitude: 12.9416,
    longitude: 77.5738,
    amenities: ['WHEELCHAIR_ACCESS', 'HEARING_LOOP'],
    description: 'A restored single-screen theatre with a balcony and a second studio screen.',
    halls: [
      { name: 'Main Hall', formats: ['2D'] },
      { name: 'Studio', formats: ['2D'] },
    ],
    categories: [
      { ...REGULAR, basePrice: 14000 },
      { ...PREMIUM, basePrice: 21000 },
    ],
  },
];

export interface DemoMovie {
  slug: string;
  title: string;
  synopsis: string;
  durationMinutes: number;
  language: string;
  certification: string;
  genres: string[];
  /** Days before today. */
  releasedDaysAgo: number;
}

export const DEMO_MOVIES: DemoMovie[] = [
  {
    slug: 'the-midnight-projector',
    title: 'The Midnight Projector',
    synopsis:
      'A night-shift projectionist discovers a reel that shows tomorrow, and has one night to decide whether to let it play.',
    durationMinutes: 128,
    language: 'English',
    certification: 'UA13+',
    genres: ['Mystery', 'Drama'],
    releasedDaysAgo: 9,
  },
  {
    slug: 'paper-lanterns',
    title: 'Paper Lanterns',
    synopsis:
      'Two strangers keep missing each other at a riverside festival, one lantern at a time.',
    durationMinutes: 141,
    language: 'Hindi',
    certification: 'U',
    genres: ['Romance', 'Drama'],
    releasedDaysAgo: 3,
  },
  {
    slug: 'monsoon-signal',
    title: 'Monsoon Signal',
    synopsis: 'A coastal radio operator picks up a distress call that should not exist.',
    durationMinutes: 117,
    language: 'Marathi',
    certification: 'UA16+',
    genres: ['Thriller'],
    releasedDaysAgo: 16,
  },
  {
    slug: 'orbit-of-small-things',
    title: 'Orbit of Small Things',
    synopsis: 'A curious girl builds a satellite out of everyday objects, and it actually works.',
    durationMinutes: 96,
    language: 'English',
    certification: 'U',
    genres: ['Family', 'Science fiction'],
    releasedDaysAgo: 1,
  },
  {
    slug: 'the-last-matinee',
    title: 'The Last Matinee',
    synopsis:
      "An old cinema's staff stage one final, chaotic afternoon show before it closes for good.",
    durationMinutes: 109,
    language: 'English',
    certification: 'UA7+',
    genres: ['Comedy'],
    releasedDaysAgo: 23,
  },
  {
    slug: 'kite-season',
    title: 'Kite Season',
    synopsis: 'Three generations of a family compete in the neighbourhood kite festival.',
    durationMinutes: 132,
    language: 'Kannada',
    certification: 'U',
    genres: ['Drama', 'Family'],
    releasedDaysAgo: 6,
  },
];

/** Local start times for each hall. Spacing allows the longest movie plus the 15-minute turnaround. */
export const SHOW_TIMES = ['10:00', '13:30', '17:00', '20:30'] as const;
export const DAYS_AHEAD = 7;

/** Demo coupons (docs/03 §6): 10 % off capped at ₹150, and ₹100 off orders of ₹500 or more. */
export const DEMO_COUPONS = [
  {
    code: 'WELCOME10',
    description: '10% off, up to ₹150',
    discountType: 'PERCENT' as const,
    discountValue: 1000,
    maxDiscountMinor: 15000,
    usageLimitPerUser: 1,
  },
  {
    code: 'FLAT100',
    description: '₹100 off orders of ₹500 or more',
    discountType: 'FLAT' as const,
    discountValue: 10000,
    minOrderMinor: 50000,
  },
];
