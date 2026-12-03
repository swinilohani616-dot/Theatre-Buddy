import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { page } from '../../../test/fixtures';
import { problem, renderRoute } from '../../../test/render';
import {
  CAT_PREMIUM,
  CAT_REGULAR,
  EVENT_ID,
  HALL_ID,
  OPTIONS,
  SHOW_A,
  SHOW_B,
  VENUE_ID,
  mockAdminApi,
  showDetail,
  showItem,
  signInAs,
} from './admin-fixtures';

const SECOND = showItem({ id: SHOW_B, startsAt: '2026-12-20T16:30:00.000Z', status: 'SCHEDULED' });

describe('admin shows list', () => {
  it('lists shows and sends the filters from the URL to the API', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({
      'GET /api/v1/admin/shows': { body: page([showItem(), SECOND]) },
    });
    const { router } = renderRoute('/admin/shows?status=ON_SALE');
    const table = await screen.findByRole('table', { name: 'Shows' });
    expect(within(table).getAllByText('The Midnight Projector')).toHaveLength(2);
    expect(within(table).getByText(/20 Dec, 6:30 pm/)).toBeTruthy();
    expect(within(table).getAllByText(/7 sold · 2 held · 1 blocked/)).toHaveLength(2);
    expect(requests.find((r) => r.path === '/api/v1/admin/shows')?.search.get('status')).toBe(
      'ON_SALE',
    );

    fireEvent.change(screen.getByLabelText('Theatre'), { target: { value: VENUE_ID } });
    await waitFor(() => expect(router.state.location.search).toContain(`venueId=${VENUE_ID}`));
    await waitFor(() =>
      expect(
        requests.some(
          (r) => r.path === '/api/v1/admin/shows' && r.search.get('venueId') === VENUE_ID,
        ),
      ).toBe(true),
    );
  });

  it('says so when no show matches', async () => {
    signInAs('PLATFORM_ADMIN');
    mockAdminApi({ 'GET /api/v1/admin/shows': { body: page([]) } });
    renderRoute('/admin/shows');
    expect(await screen.findByText('No shows match')).toBeTruthy();
  });

  it('edits the prices of the selected shows in paise', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({
      'GET /api/v1/admin/shows': { body: page([showItem(), SECOND]) },
      'PUT /api/v1/admin/shows/prices': { body: { updated: 2 } },
    });
    renderRoute('/admin/shows');
    fireEvent.click(await screen.findByLabelText('Select all shows'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit prices' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit prices of 2 shows' });
    fireEvent.change(within(dialog).getByLabelText('Premium'), { target: { value: '349.50' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save prices' }));
    expect(await screen.findByText('Prices updated for 2 shows.')).toBeTruthy();
    const sent = requests.find((r) => r.method === 'PUT');
    expect(sent?.body).toEqual({
      showIds: [SHOW_A, SHOW_B],
      prices: [{ categoryId: CAT_PREMIUM, amountMinor: 34950 }],
    });
    expect(CAT_REGULAR).not.toBe(CAT_PREMIUM);
  });

  it('opens sales show by show and reports the ones that failed', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({
      'GET /api/v1/admin/shows': {
        body: page([SECOND, showItem({ id: SHOW_A, status: 'SCHEDULED' })]),
      },
      [`POST /api/v1/admin/shows/${SHOW_B}/open-sales`]: { body: { id: SHOW_B } },
      [`POST /api/v1/admin/shows/${SHOW_A}/open-sales`]: problem(422, 'PRICES_INCOMPLETE', {
        detail: 'Set a price for every seat category.',
      }),
    });
    renderRoute('/admin/shows');
    fireEvent.click(await screen.findByLabelText('Select all shows'));
    fireEvent.click(screen.getByRole('button', { name: 'Open sales' }));
    expect(await screen.findByText('Open sales: 1 show done, 1 failed.')).toBeTruthy();
    expect(screen.getByText(/Set a price for every seat category/)).toBeTruthy();
    expect(requests.filter((r) => r.path.endsWith('/open-sales'))).toHaveLength(2);
  });

  it('gives staff without manager rights no write actions', async () => {
    signInAs('STAFF');
    mockAdminApi(
      { 'GET /api/v1/admin/shows': { body: page([showItem({ canManage: false })]) } },
      { ...OPTIONS, venues: OPTIONS.venues.map((v) => ({ ...v, canManage: false })) },
    );
    renderRoute('/admin/shows');
    fireEvent.click(await screen.findByLabelText('Select all shows'));
    expect(screen.getByText('You can view these shows but not change them.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit prices' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Schedule shows' })).toBeNull();
  });
});

describe('scheduling shows', () => {
  const preview = {
    timezone: 'Asia/Kolkata',
    createCount: 1,
    skipCount: 1,
    occurrences: [
      {
        startsAt: '2026-12-21T12:30:00.000Z',
        endsAt: '2026-12-21T14:38:00.000Z',
        localDate: '2026-12-21',
        localTime: '18:00',
        skipReason: null,
        clashesWith: null,
      },
      {
        startsAt: '2026-12-22T12:30:00.000Z',
        endsAt: '2026-12-22T14:38:00.000Z',
        localDate: '2026-12-22',
        localTime: '18:00',
        skipReason: 'HALL_OVERLAP',
        clashesWith: { showId: SHOW_A, eventTitle: 'Dune', startsAt: '2026-12-22T12:00:00.000Z' },
      },
    ],
  };

  it('previews clashes, then creates the shows that fit', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({
      'POST /api/v1/admin/shows/schedule/preview': { body: preview },
      'POST /api/v1/admin/shows/schedule': {
        status: 201,
        body: {
          created: [{ showId: SHOW_B, startsAt: preview.occurrences[0]!.startsAt }],
          skipped: [{ startsAt: preview.occurrences[1]!.startsAt, reason: 'HALL_OVERLAP' }],
        },
      },
    });
    renderRoute('/admin/shows/new');
    const form = await screen.findByRole('form', { name: 'Schedule shows' });
    fireEvent.click(within(form).getByRole('button', { name: 'Preview' }));
    // Validated locally first: nothing is sent.
    await waitFor(() =>
      expect(screen.getByLabelText('Theatre').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(requests.some((r) => r.path.endsWith('/preview'))).toBe(false);

    fireEvent.change(screen.getByLabelText('Theatre'), { target: { value: VENUE_ID } });
    fireEvent.change(screen.getByLabelText('Hall'), { target: { value: HALL_ID } });
    fireEvent.change(screen.getByLabelText('Film'), { target: { value: EVENT_ID } });
    fireEvent.change(screen.getByLabelText('Format'), { target: { value: '2D' } });
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' })); // drop Saturdays
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    expect(await screen.findByText('Clashes with Dune at 5:30 pm')).toBeTruthy();
    expect(screen.getByText('Will be created')).toBeTruthy();
    expect(requests.find((r) => r.path.endsWith('/preview'))?.body).toEqual({
      eventId: EVENT_ID,
      hallId: HALL_ID,
      format: '2D',
      startDate: '2026-12-21',
      endDate: '2026-12-22',
      times: ['18:00'],
      daysOfWeek: [1, 2, 3, 4, 5, 7],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create 1 show' }));
    expect(await screen.findByText('1 show created')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'See the shows in this hall' }).getAttribute('href'),
    ).toBe(`/admin/shows?venueId=${VENUE_ID}&hallId=${HALL_ID}`);
  });
});

describe('show detail', () => {
  it('cancels the show with a reason and shows the refund progress', async () => {
    signInAs('PLATFORM_ADMIN');
    let cancelled = false;
    const progress = {
      status: 'IN_PROGRESS' as const,
      reason: 'Projector failure',
      notifyCustomers: false,
      requestedAt: '2026-12-19T10:00:00.000Z',
      completedAt: null,
      bookingsProcessed: 1,
      bookingsRemaining: 2,
      holdsReleased: 4,
      refunds: { succeeded: 1, pending: 0, failed: 0 },
      lastError: null,
    };
    const requests = mockAdminApi({
      [`GET /api/v1/admin/shows/${SHOW_A}`]: () => ({
        body: cancelled
          ? showDetail({ status: 'CANCELLED', cancellation: progress })
          : showDetail(),
      }),
      [`POST /api/v1/admin/shows/${SHOW_A}/cancel`]: () => {
        cancelled = true;
        return { body: { id: SHOW_A, status: 'CANCELLED', cancellation: progress } };
      },
    });
    renderRoute(`/admin/shows/${SHOW_A}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel show' }));
    const dialog = screen.getByRole('dialog', { name: /Cancel The Midnight Projector/ });
    const submit = within(dialog).getByRole('button', { name: 'Cancel show and refund' });
    expect((submit as HTMLButtonElement).disabled).toBe(true); // needs the confirmation
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Projector failure' },
    });
    fireEvent.click(within(dialog).getByLabelText('Email customers about the cancellation'));
    fireEvent.click(within(dialog).getByLabelText(/I understand/));
    fireEvent.click(submit);

    expect(await screen.findByText('Cancelling: refunding customers…')).toBeTruthy();
    expect(requests.find((r) => r.path.endsWith('/cancel'))?.body).toEqual({
      reason: 'Projector failure',
      notifyCustomers: false,
    });
    const stats = screen.getByRole('status', { name: '' });
    expect(within(stats).getByText('Bookings remaining').nextSibling?.textContent).toBe('2');
    expect(screen.queryByRole('button', { name: 'Cancel show' })).toBeNull();
  });

  it('saves the price grid of one show', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({
      [`GET /api/v1/admin/shows/${SHOW_A}`]: { body: showDetail() },
      [`PUT /api/v1/admin/shows/${SHOW_A}/prices`]: { body: { id: SHOW_A } },
    });
    renderRoute(`/admin/shows/${SHOW_A}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit prices' }));
    expect(screen.getByLabelText<HTMLInputElement>('Regular').value).toBe('200');
    fireEvent.change(screen.getByLabelText('Premium'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save prices' }));
    await waitFor(() =>
      expect(requests.find((r) => r.method === 'PUT')?.body).toEqual({
        prices: [
          { categoryId: CAT_REGULAR, amountMinor: 20000 },
          { categoryId: CAT_PREMIUM, amountMinor: 40000 },
        ],
      }),
    );
  });

  it('shows staff a read-only show', async () => {
    signInAs('STAFF');
    mockAdminApi({
      [`GET /api/v1/admin/shows/${SHOW_A}`]: { body: showDetail({ canManage: false }) },
    });
    renderRoute(`/admin/shows/${SHOW_A}`);
    expect(await screen.findByText('You can view this show but not change it.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel show' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit prices' })).toBeNull();
  });
});
