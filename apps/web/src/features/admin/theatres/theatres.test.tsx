import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminVenueDetail, AdminVenueSummary, User } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../auth/session';
import { PUNE, USER } from '../../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../../test/render';
import { toCreateVenue, venueFormValues, venueServerFields, EMPTY_VENUE } from './venue-form';

const VENUE = '0190f0a0-0000-7000-8000-0000000000a1';

function signIn(role: User['role']) {
  applyAuthResponse({ user: { ...USER, role }, accessToken: 'token', expiresIn: 900 });
}

const summary = (i: number, overrides: Partial<AdminVenueSummary> = {}): AdminVenueSummary => ({
  id: `0190f0a0-0000-7000-8000-0000000000${String(i).padStart(2, '0')}`,
  slug: `theatre-${i}`,
  name: `Theatre ${i}`,
  venueType: 'CINEMA',
  status: 'ACTIVE',
  city: { id: PUNE.id, name: 'Bengaluru' },
  addressLine1: `${i} MG Road`,
  hallCount: 2,
  hallsWithLayout: 1,
  updatedAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

const DETAIL: AdminVenueDetail = {
  id: VENUE,
  slug: 'pvr-nexus',
  name: 'PVR Nexus',
  venueType: 'CINEMA',
  status: 'ACTIVE',
  city: { id: PUNE.id, name: 'Bengaluru' },
  addressLine1: 'Hosur Road',
  addressLine2: null,
  postalCode: '560095',
  latitude: null,
  longitude: null,
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  taxRateBps: 1800,
  convenienceFeeMinor: 3000,
  holdTtlSeconds: 480,
  amenities: ['RECLINERS'],
  imageUrl: null,
  description: null,
  updatedAt: '2026-12-01T00:00:00Z',
  halls: [
    {
      id: '0190f0a0-0000-7000-8000-0000000000b1',
      name: 'Audi 1',
      formats: ['2D', '3D'],
      status: 'ACTIVE',
      activeLayout: { id: 'l1', version: 3, seatCount: 347 },
      draftCount: 1,
    },
  ],
  seatCategories: [
    { id: 'c1', code: 'CLASSIC', name: 'Classic', colorHex: '#B9B0C4', sortOrder: 0 },
  ],
  access: { canManage: true, roles: ['VENUE_MANAGER'] },
};

function setup(routes: Parameters<typeof mockApi>[0], path: string) {
  const requests = mockApi({
    'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
    ...routes,
  });
  return { requests, ...renderRoute(path) };
}

describe('theatre list', () => {
  it('lists, searches, filters and pages theatres', async () => {
    signIn('PLATFORM_ADMIN');
    const { requests } = setup(
      {
        'GET /api/v1/admin/venues': (req) =>
          req.search.get('cursor')
            ? { body: { items: [summary(3)], nextCursor: null } }
            : {
                body: { items: [summary(1), summary(2, { status: 'DRAFT' })], nextCursor: 'next' },
              },
      },
      '/admin/theatres',
    );
    const table = await screen.findByRole('table', { name: 'Theatres' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('link', { name: 'Theatre 2' }).getAttribute('href')).toBe(
      `/admin/theatres/${summary(2).id}`,
    );
    expect(screen.getByRole('link', { name: 'Add a theatre' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show more theatres' }));
    expect(await within(table).findByRole('link', { name: 'Theatre 3' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search by name or address'), {
      target: { value: 'nexus' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inactive' }));
    await waitFor(() =>
      expect(
        requests.some(
          (r) => r.search.get('q') === 'nexus' && r.search.get('status') === 'INACTIVE',
        ),
      ).toBe(true),
    );
  });

  it('shows staff their theatres without the add button, and empty and error states', async () => {
    signIn('STAFF');
    setup(
      { 'GET /api/v1/admin/venues': { body: { items: [], nextCursor: null } } },
      '/admin/theatres',
    );
    expect(await screen.findByText('No theatres yet')).toBeTruthy();
    expect(screen.getByText(/Ask a platform admin/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Add a theatre' })).toBeNull();
  });

  it('offers a retry when the list fails', async () => {
    signIn('STAFF');
    setup({ 'GET /api/v1/admin/venues': problem(500, 'INTERNAL') }, '/admin/theatres');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('creating a theatre', () => {
  it('validates on the client, then creates and opens the theatre', async () => {
    signIn('PLATFORM_ADMIN');
    const { requests, router } = setup(
      {
        'GET /api/v1/admin/cities': {
          body: [
            {
              id: PUNE.id,
              name: 'Bengaluru',
              region: 'Karnataka',
              countryCode: 'IN',
              timezone: 'Asia/Kolkata',
            },
          ],
        },
        'POST /api/v1/admin/venues': { status: 201, body: { id: VENUE } },
        [`GET /api/v1/admin/venues/${VENUE}`]: { body: DETAIL },
      },
      '/admin/theatres/new',
    );
    const submit = await screen.findByRole('button', { name: 'Add theatre' });
    fireEvent.click(submit);
    const name = screen.getByLabelText('Name');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(requests.some((r) => r.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('City'), { target: { value: PUNE.id } });
    fireEvent.change(name, { target: { value: 'Galaxy Central' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '1 Road' } });
    fireEvent.change(screen.getByLabelText('Postal code'), { target: { value: '560001' } });
    fireEvent.change(screen.getByLabelText('Convenience fee per booking'), {
      target: { value: '30' },
    });
    fireEvent.click(screen.getByLabelText('Parking'));
    fireEvent.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/theatres/${VENUE}`));
    const post = requests.find((r) => r.method === 'POST' && r.path === '/api/v1/admin/venues');
    expect(post!.body).toMatchObject({
      cityId: PUNE.id,
      name: 'Galaxy Central',
      taxRateBps: 1800,
      convenienceFeeMinor: 3000,
      holdTtlSeconds: 480,
      amenities: ['PARKING'],
      status: 'DRAFT',
    });
  });

  it('shows server field errors next to the field', async () => {
    signIn('PLATFORM_ADMIN');
    setup(
      {
        'GET /api/v1/admin/cities': {
          body: [
            {
              id: PUNE.id,
              name: 'Bengaluru',
              region: 'Karnataka',
              countryCode: 'IN',
              timezone: 'Asia/Kolkata',
            },
          ],
        },
        'POST /api/v1/admin/venues': problem(409, 'SLUG_TAKEN', {
          fields: [{ path: 'name', message: 'Already in use' }],
        }),
      },
      '/admin/theatres/new',
    );
    fireEvent.change(await screen.findByLabelText('City'), { target: { value: PUNE.id } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Galaxy' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '1 Road' } });
    fireEvent.change(screen.getByLabelText('Postal code'), { target: { value: '560001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add theatre' }));
    expect(await screen.findByText('Already in use')).toBeTruthy();
  });

  it('tells staff that only platform admins add theatres', async () => {
    signIn('STAFF');
    setup({}, '/admin/theatres/new');
    expect(await screen.findByText('Only platform admins can add theatres')).toBeTruthy();
  });
});

describe('theatre detail', () => {
  it('shows halls, categories and settings, and deactivates the theatre', async () => {
    signIn('STAFF');
    const { requests } = setup(
      {
        [`GET /api/v1/admin/venues/${VENUE}`]: { body: DETAIL },
        [`PATCH /api/v1/admin/venues/${VENUE}`]: { body: { id: VENUE } },
      },
      `/admin/theatres/${VENUE}`,
    );
    expect(await screen.findByRole('heading', { name: 'PVR Nexus' })).toBeTruthy();
    expect(screen.getByText('Layout version 3, 347 seats · 1 draft')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Edit the layout of Audi 1' }).getAttribute('href'),
    ).toBe(`/admin/theatres/${VENUE}/halls/${DETAIL.halls[0]!.id}/layout`);
    expect(screen.getByText('CLASSIC')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Tax rate (%)').value).toBe('18');

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate theatre' }));
    expect(await screen.findByText('The theatre is now inactive.')).toBeTruthy();
    expect(requests.find((r) => r.method === 'PATCH')!.body).toEqual({ status: 'INACTIVE' });
  });

  it('adds a hall and a seat category', async () => {
    signIn('PLATFORM_ADMIN');
    const { requests } = setup(
      {
        [`GET /api/v1/admin/venues/${VENUE}`]: { body: DETAIL },
        [`POST /api/v1/admin/venues/${VENUE}/halls`]: { status: 201, body: { id: 'h2' } },
        [`POST /api/v1/admin/venues/${VENUE}/seat-categories`]: { status: 201, body: { id: 'c2' } },
      },
      `/admin/theatres/${VENUE}`,
    );
    const hallForm = await screen.findByRole('form', { name: 'Add a hall' });
    fireEvent.change(within(hallForm).getByLabelText('Hall name'), { target: { value: 'Audi 2' } });
    fireEvent.click(within(hallForm).getByLabelText('IMAX'));
    fireEvent.click(within(hallForm).getByRole('button', { name: 'Add hall' }));
    await waitFor(() =>
      expect(requests.find((r) => r.path.endsWith('/halls'))!.body).toEqual({
        name: 'Audi 2',
        formats: ['2D', 'IMAX'],
      }),
    );

    const categoryForm = screen.getByRole('form', { name: 'Add a seat category' });
    fireEvent.change(within(categoryForm).getByLabelText('Code'), { target: { value: 'prime' } });
    fireEvent.change(within(categoryForm).getByLabelText('Name'), { target: { value: 'Prime' } });
    fireEvent.change(within(categoryForm).getByLabelText('Colour'), { target: { value: 'red' } });
    fireEvent.click(within(categoryForm).getByRole('button', { name: 'Add category' }));
    expect(within(categoryForm).getByText('Use a hex colour such as #B4485F')).toBeTruthy();
    fireEvent.change(within(categoryForm).getByLabelText('Colour'), {
      target: { value: '#B4485F' },
    });
    fireEvent.click(within(categoryForm).getByRole('button', { name: 'Add category' }));
    await waitFor(() =>
      expect(requests.find((r) => r.path.endsWith('/seat-categories'))!.body).toEqual({
        code: 'PRIME',
        name: 'Prime',
        colorHex: '#B4485F',
        sortOrder: 0,
      }),
    );
  });

  it('is read-only for box office staff', async () => {
    signIn('STAFF');
    setup(
      {
        [`GET /api/v1/admin/venues/${VENUE}`]: {
          body: { ...DETAIL, access: { canManage: false, roles: ['BOX_OFFICE'] } },
        },
      },
      `/admin/theatres/${VENUE}`,
    );
    expect(await screen.findByText(/only its managers can change it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deactivate theatre' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getByRole('link', { name: 'View the layout of Audi 1' })).toBeTruthy();
  });

  it('explains a theatre the staff member cannot see', async () => {
    signIn('STAFF');
    setup(
      {
        [`GET /api/v1/admin/venues/${VENUE}`]: problem(403, 'FORBIDDEN', {
          detail: 'You do not work at this theatre.',
        }),
      },
      `/admin/theatres/${VENUE}`,
    );
    expect(await screen.findByText('You do not work at this theatre.')).toBeTruthy();
  });
});

describe('venue form model', () => {
  it('converts display units to API units and back', () => {
    const values = venueFormValues(DETAIL);
    expect(values).toMatchObject({
      taxRateBps: '18',
      convenienceFeeMinor: '30',
      holdTtlSeconds: '8',
    });
    const parsed = toCreateVenue({ ...values, holdTtlSeconds: '1' });
    expect(parsed).toEqual({ ok: false, errors: { holdTtlSeconds: 'Enter 2 to 30 minutes' } });
    expect(toCreateVenue(EMPTY_VENUE).ok).toBe(false);
  });

  it('reports a taken URL name on the name field', () => {
    expect(venueServerFields({ slug: 'Already in use' })).toEqual({
      name: 'Another theatre already uses this name',
    });
    expect(venueServerFields({ postalCode: 'Too long' })).toEqual({ postalCode: 'Too long' });
  });
});
