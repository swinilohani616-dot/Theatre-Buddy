import type {
  AdminOperationsOptions,
  AdminShowDetail,
  AdminShowListItem,
  User,
} from '@theatre-buddy/contracts';
import { applyAuthResponse } from '../../../auth/session';
import { PUNE, USER } from '../../../test/fixtures';
import { CATEGORIES, makeLayout } from '../../../test/layout-fixture';
import { mockApi, type MockRequest } from '../../../test/render';

/** Test data for the admin operations pages. */

export const VENUE_ID = '0190f0a0-0000-7000-8000-0000000000f1';
export const OTHER_VENUE_ID = '0190f0a0-0000-7000-8000-0000000000f2';
export const HALL_ID = '0190f0a0-0000-7000-8000-0000000000d1';
export const EVENT_ID = '0190f0a0-0000-7000-8000-0000000000e1';
export const SHOW_A = '0190f0a0-0000-7000-8000-0000000000a1';
export const SHOW_B = '0190f0a0-0000-7000-8000-0000000000b1';
export const SHOW_C = '0190f0a0-0000-7000-8000-0000000000c1';

/** Seat categories with real ids (the scheduler sends them to the API, which wants UUIDs). */
export const CAT_REGULAR = '0190f0a0-0000-7000-8000-0000000000aa';
export const CAT_PREMIUM = '0190f0a0-0000-7000-8000-0000000000bb';
export const OPTION_CATEGORIES = [
  { id: CAT_REGULAR, code: 'REGULAR', name: 'Regular', colorHex: '#B9B0C4' },
  { id: CAT_PREMIUM, code: 'PREMIUM', name: 'Premium', colorHex: '#B4485F' },
];

export const OPTIONS: AdminOperationsOptions = {
  venues: [
    {
      id: VENUE_ID,
      name: 'PVR Nexus',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      canManage: true,
      halls: [
        { id: HALL_ID, name: 'Audi 1', formats: ['2D', 'IMAX'], active: true, hasLayout: true },
      ],
      categories: OPTION_CATEGORIES,
    },
    {
      id: OTHER_VENUE_ID,
      name: 'INOX Garuda',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      canManage: true,
      halls: [],
      categories: [],
    },
  ],
  events: [
    { id: EVENT_ID, title: 'The Midnight Projector', durationMinutes: 128, status: 'PUBLISHED' },
  ],
};

export function showItem(overrides: Partial<AdminShowListItem> = {}): AdminShowListItem {
  return {
    id: SHOW_A,
    startsAt: '2026-12-20T13:00:00.000Z',
    endsAt: '2026-12-20T15:08:00.000Z',
    status: 'ON_SALE',
    format: '2D',
    event: { id: EVENT_ID, title: 'The Midnight Projector' },
    hall: { id: HALL_ID, name: 'Audi 1' },
    venue: { id: VENUE_ID, name: 'PVR Nexus', timezone: 'Asia/Kolkata' },
    currency: 'INR',
    prices: [{ categoryId: CAT_REGULAR, amountMinor: 20000 }],
    seats: { total: 30, available: 20, held: 2, booked: 7, blocked: 1 },
    confirmedBookings: 3,
    canManage: true,
    cancellation: null,
    ...overrides,
  };
}

export function showDetail(overrides: Partial<AdminShowDetail> = {}): AdminShowDetail {
  return { ...showItem(), layoutId: 'layout-1', categories: OPTION_CATEGORIES, ...overrides };
}

export function signInAs(role: User['role']) {
  applyAuthResponse({ user: { ...USER, role }, accessToken: 'access-token', expiresIn: 900 });
}

/** mockApi with the routes every admin page needs (header city list, options). */
export function mockAdminApi(
  routes: Parameters<typeof mockApi>[0],
  options: AdminOperationsOptions = OPTIONS,
): MockRequest[] {
  return mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    'GET /api/v1/admin/operations/options': { body: options },
    ...routes,
  });
}

/** The test layout with the admin fixtures' category ids (the API sends UUIDs). */
export function adminLayout() {
  const layout = makeLayout();
  const ids = new Map([
    [CATEGORIES[0]!.id, CAT_REGULAR],
    [CATEGORIES[1]!.id, CAT_PREMIUM],
  ]);
  return {
    ...layout,
    categories: OPTION_CATEGORIES,
    seats: layout.seats.map((s) => ({ ...s, categoryId: ids.get(s.categoryId) ?? s.categoryId })),
  };
}
