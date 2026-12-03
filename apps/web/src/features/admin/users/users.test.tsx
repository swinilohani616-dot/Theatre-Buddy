import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminUserDetail, AdminUserListItem, User } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../auth/session';
import { USER } from '../../../test/fixtures';
import { mockApi, problem, renderRoute, type MockRequest } from '../../../test/render';

const ME = { ...USER, id: 'admin-1', role: 'PLATFORM_ADMIN' as const };
const ASHA_ID = '0190f0a0-0000-7000-8000-0000000a5a01';
const VENUE_ID = '0190f0a0-0000-7000-8000-0000000000v1';

function signIn(role: User['role'] = 'PLATFORM_ADMIN') {
  applyAuthResponse({ user: { ...ME, role }, accessToken: 'token', expiresIn: 900 });
}

const listItem = (over: Partial<AdminUserListItem> = {}): AdminUserListItem => ({
  id: ASHA_ID,
  email: 'asha@theatrebuddy.test',
  fullName: 'Asha Rao',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00Z',
  lastLoginAt: '2026-12-03T10:00:00Z',
  staffRoleCount: 0,
  ...over,
});

const detail = (over: Partial<AdminUserDetail> = {}): AdminUserDetail => ({
  ...listItem(),
  phone: null,
  emailVerifiedAt: null,
  lockedUntil: null,
  updatedAt: '2026-12-03T10:00:00Z',
  staffRoles: [],
  bookings: { total: 0, confirmed: 0, recent: [] },
  signIns: [
    {
      signedInAt: '2026-12-03T10:00:00Z',
      lastActiveAt: '2026-12-03T10:05:00Z',
      userAgent: 'Mozilla/5.0',
      ip: '127.0.0.1',
      active: true,
      revokeReason: null,
    },
  ],
  activeSessionCount: 1,
  ...over,
});

const LOOKUPS = {
  venues: [{ id: VENUE_ID, name: 'PVR Orion', cityName: 'Bengaluru' }],
  events: [],
};

describe('admin users list', () => {
  it('searches, filters by role and pages with a cursor', async () => {
    signIn();
    const requests = mockApi({
      'GET /api/v1/admin/users': (req: MockRequest) =>
        req.search.get('cursor') === 'page2'
          ? { body: { items: [listItem({ id: 'u2', fullName: 'Ravi K' })], nextCursor: null } }
          : { body: { items: [listItem()], nextCursor: 'page2' } },
    });
    renderRoute('/admin/users');
    expect(await screen.findByRole('link', { name: 'Asha Rao' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Name or email'), { target: { value: 'asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(requests.at(-1)!.search.get('q')).toBe('asha'));

    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'STAFF' } });
    await waitFor(() => expect(requests.at(-1)!.search.get('role')).toBe('STAFF'));
    expect(requests.at(-1)!.search.get('q')).toBe('asha');

    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('link', { name: 'Ravi K' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await screen.findByRole('link', { name: 'Asha Rao' })).toBeTruthy();
  });

  it('shows an empty state and an error state', async () => {
    signIn();
    mockApi({ 'GET /api/v1/admin/users': { body: { items: [], nextCursor: null } } });
    renderRoute('/admin/users?q=nobody');
    expect(await screen.findByText('No users match')).toBeTruthy();
  });

  it('explains a failure with a retry', async () => {
    signIn();
    mockApi({ 'GET /api/v1/admin/users': problem(500, 'INTERNAL') });
    renderRoute('/admin/users');
    expect(await screen.findByText("This couldn't be loaded")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('turns theatre staff away even by direct URL', async () => {
    signIn('STAFF');
    const requests = mockApi({});
    renderRoute('/admin/users');
    expect(await screen.findByText('This section is for platform admins only.')).toBeTruthy();
    expect(requests.some((r) => r.path.startsWith('/api/v1/admin/users'))).toBe(false);
  });
});

describe('admin user detail', () => {
  it('suspends after confirmation and shows the result', async () => {
    signIn();
    const requests = mockApi({
      [`GET /api/v1/admin/users/${ASHA_ID}`]: { body: detail() },
      'GET /api/v1/admin/lookups': { body: LOOKUPS },
      [`PATCH /api/v1/admin/users/${ASHA_ID}`]: {
        body: detail({ status: 'SUSPENDED', activeSessionCount: 0 }),
      },
    });
    renderRoute(`/admin/users/${ASHA_ID}`);
    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeTruthy();
    expect(screen.getByText('Mozilla/5.0')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Suspend account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    expect(
      await screen.findByText('Asha Rao is suspended and has been signed out everywhere.'),
    ).toBeTruthy();
    expect(requests.find((r) => r.method === 'PATCH')!.body).toEqual({ status: 'SUSPENDED' });
    expect(screen.getByText('Suspended')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reactivate account' })).toBeTruthy();
  });

  it('shows the API refusal for a change that breaks a safety rule', async () => {
    signIn();
    mockApi({
      [`GET /api/v1/admin/users/${ASHA_ID}`]: { body: detail({ role: 'PLATFORM_ADMIN' }) },
      'GET /api/v1/admin/lookups': { body: LOOKUPS },
      [`PATCH /api/v1/admin/users/${ASHA_ID}`]: problem(409, 'LAST_PLATFORM_ADMIN', {
        detail: 'This is the only active platform admin.',
      }),
    });
    renderRoute(`/admin/users/${ASHA_ID}`);
    fireEvent.change(await screen.findByLabelText('Role'), { target: { value: 'CUSTOMER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Change role' })).getByRole('button', {
        name: 'Change role',
      }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This is the only active platform admin.');
  });

  it('disables role and suspension controls on your own account', async () => {
    signIn();
    mockApi({
      'GET /api/v1/admin/users/admin-1': {
        body: detail({ id: 'admin-1', role: 'PLATFORM_ADMIN' }),
      },
      'GET /api/v1/admin/lookups': { body: LOOKUPS },
    });
    renderRoute('/admin/users/admin-1');
    expect(await screen.findByText(/This is your account/)).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Suspend account' }).disabled,
    ).toBe(true);
    expect(screen.getByLabelText<HTMLSelectElement>('Role').disabled).toBe(true);
  });

  it('assigns the user to a theatre', async () => {
    signIn();
    let assigned = false;
    const requests = mockApi({
      [`GET /api/v1/admin/users/${ASHA_ID}`]: () => ({
        body: assigned
          ? detail({
              role: 'STAFF',
              staffRoles: [
                {
                  id: 'a1',
                  venueId: VENUE_ID,
                  venueName: 'PVR Orion',
                  cityName: 'Bengaluru',
                  role: 'BOX_OFFICE',
                  grantedAt: '2026-12-04T00:00:00Z',
                },
              ],
            })
          : detail(),
      }),
      'GET /api/v1/admin/lookups': { body: LOOKUPS },
      [`POST /api/v1/admin/users/${ASHA_ID}/staff-roles`]: () => {
        assigned = true;
        return { status: 201, body: { id: 'a1' } };
      },
    });
    renderRoute(`/admin/users/${ASHA_ID}`);
    const theatre = await screen.findByLabelText('Theatre');
    await screen.findByRole('option', { name: 'PVR Orion (Bengaluru)' });
    fireEvent.change(theatre, { target: { value: VENUE_ID } });
    fireEvent.change(screen.getByLabelText('Staff role'), { target: { value: 'BOX_OFFICE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText(/Box office/, { selector: 'span' })).toBeTruthy();
    expect(requests.find((r) => r.method === 'POST')!.body).toEqual({
      venueId: VENUE_ID,
      role: 'BOX_OFFICE',
    });
  });

  it('links recent bookings to the admin booking page', async () => {
    signIn();
    mockApi({
      [`GET /api/v1/admin/users/${ASHA_ID}`]: {
        body: detail({
          bookings: {
            total: 1,
            confirmed: 1,
            recent: [
              {
                bookingId: 'booking-1',
                bookingRef: 'E9YCGV45',
                status: 'CONFIRMED',
                total: { amountMinor: 173540, currency: 'INR' },
                createdAt: '2026-12-03T10:00:00Z',
                eventTitle: 'Ramayana',
                venueName: 'PVR Directors Cut',
                startsAt: '2026-12-05T02:40:00Z',
                timezone: 'Asia/Kolkata',
              },
            ],
          },
        }),
      },
      'GET /api/v1/admin/lookups': { body: LOOKUPS },
    });
    renderRoute(`/admin/users/${ASHA_ID}`);
    const link = await screen.findByRole('link', { name: 'E9YCGV45' });
    expect(link.getAttribute('href')).toBe('/admin/bookings/booking-1');
  });

  it('reports a missing user', async () => {
    signIn();
    mockApi({});
    renderRoute(`/admin/users/${ASHA_ID}`);
    expect(await screen.findByText('This user does not exist')).toBeTruthy();
  });
});
