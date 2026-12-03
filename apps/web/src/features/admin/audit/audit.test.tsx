import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AuditListItem } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../auth/session';
import { USER } from '../../../test/fixtures';
import { mockApi, renderRoute } from '../../../test/render';

const item = (over: Partial<AuditListItem> = {}): AuditListItem => ({
  id: '42',
  createdAt: '2026-12-04T10:00:00Z',
  actorType: 'USER',
  actor: { id: 'admin-1', email: 'admin@theatrebuddy.test', fullName: 'Platform Admin' },
  action: 'coupon.update',
  entityType: 'coupon',
  entityId: 'c1',
  requestId: 'req-1',
  ip: '127.0.0.1',
  ...over,
});

function setup(path = '/admin/audit') {
  applyAuthResponse({
    user: { ...USER, role: 'PLATFORM_ADMIN' },
    accessToken: 'token',
    expiresIn: 900,
  });
  const requests = mockApi({
    'GET /api/v1/admin/audit-logs': { body: { items: [item()], nextCursor: null } },
    'GET /api/v1/admin/audit-logs/facets': {
      body: { actions: ['coupon.update', 'user.suspend'], entityTypes: ['coupon', 'user'] },
    },
    'GET /api/v1/admin/lookups': { body: { venues: [], events: [] } },
    'GET /api/v1/admin/audit-logs/42': {
      body: {
        ...item(),
        before: { status: 'ACTIVE', discount: { type: 'FLAT', amountMinor: 5000 } },
        after: { status: 'INACTIVE', discount: { type: 'FLAT', amountMinor: 5000 } },
      },
    },
  });
  return { requests, ...renderRoute(path) };
}

describe('admin audit log', () => {
  it('lists entries and opens a before/after diff in a dialog', async () => {
    setup();
    const view = await screen.findByRole('button', { name: /View coupon.update/ });
    fireEvent.click(view);
    const dialog = await screen.findByRole('dialog', { name: 'coupon.update' });
    const status = await within(dialog).findByRole('rowheader', { name: /status/ });
    const row = status.closest('tr')!;
    expect(within(row).getByText('ACTIVE')).toBeTruthy();
    expect(within(row).getByText('INACTIVE')).toBeTruthy();
    expect(within(dialog).queryByText('discount.amountMinor')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show 2 unchanged fields' }));
    expect(within(dialog).getByText('discount.amountMinor')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(view);
  });

  it('sends the filters, with dates as local day bounds', async () => {
    const { requests } = setup();
    await screen.findByRole('button', { name: /View coupon.update/ });
    await screen.findByRole('option', { name: 'user.* (all)' });
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'user.' } });
    fireEvent.change(screen.getByLabelText('Actor (name or email)'), {
      target: { value: 'admin@' },
    });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-04' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => {
      const last = requests.filter((r) => r.path === '/api/v1/admin/audit-logs').at(-1)!;
      expect(last.search.get('action')).toBe('user.');
    });
    const last = requests.filter((r) => r.path === '/api/v1/admin/audit-logs').at(-1)!;
    expect(last.search.get('actor')).toBe('admin@');
    expect(last.search.get('from')).toBe(new Date(2026, 11, 1).toISOString());
    expect(last.search.get('to')).toBe(new Date(2026, 11, 5).toISOString());
  });

  it('opens with entity filters from a link', async () => {
    const { requests } = setup('/admin/audit?entityType=user&entityId=u1');
    await screen.findByRole('button', { name: /View/ });
    const first = requests.find((r) => r.path === '/api/v1/admin/audit-logs')!;
    expect(first.search.get('entityType')).toBe('user');
    expect(first.search.get('entityId')).toBe('u1');
  });

  it('rejects an inverted date range before sending it', async () => {
    setup();
    await screen.findByRole('button', { name: /View/ });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('Must be on or after "From"')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' }).disabled).toBe(true);
  });
});
