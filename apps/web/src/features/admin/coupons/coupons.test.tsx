import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminCoupon } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../auth/session';
import { USER } from '../../../test/fixtures';
import { mockApi, problem, renderRoute, type MockRequest } from '../../../test/render';

const COUPON: AdminCoupon = {
  id: 'c1',
  code: 'WELCOME10',
  description: '10% off, up to ₹150',
  discount: { type: 'PERCENT', percentBps: 1000, maxDiscountMinor: 15000 },
  minOrderMinor: null,
  validFrom: null,
  validUntil: null,
  usageLimitTotal: 100,
  usageLimitPerUser: 1,
  venue: null,
  event: null,
  status: 'ACTIVE',
  usage: { reserved: 1, redeemed: 4, released: 2 },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  applyAuthResponse({
    user: { ...USER, role: 'PLATFORM_ADMIN' },
    accessToken: 'token',
    expiresIn: 900,
  });
  const requests = mockApi({
    'GET /api/v1/admin/coupons': { body: { items: [COUPON], nextCursor: null } },
    'GET /api/v1/admin/lookups': {
      body: {
        venues: [
          { id: '0190f0a0-0000-7000-8000-0000000000a1', name: 'PVR Orion', cityName: 'Bengaluru' },
        ],
        events: [],
      },
    },
    ...extra,
  });
  renderRoute('/admin/coupons');
  return requests;
}

describe('admin coupons', () => {
  it('lists coupons with their rules and usage', async () => {
    setup();
    const row = (await screen.findByText('WELCOME10')).closest('tr')!;
    expect(within(row).getByText('10% off, up to ₹150.00')).toBeTruthy();
    expect(within(row).getByText(/5 of 100 · 1 per customer/)).toBeTruthy();
    expect(within(row).getByText('1 in checkout')).toBeTruthy();
  });

  it('creates a coupon, checking the fields first', async () => {
    const requests = setup({
      'POST /api/v1/admin/coupons': (req: MockRequest) => ({
        status: 201,
        body: { ...COUPON, id: 'c2', code: (req.body as { code: string }).code },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New coupon' }));
    const form = screen.getByRole('form', { name: 'New coupon' });
    fireEvent.change(within(form).getByLabelText(/^Code/), { target: { value: 'weekend' } });
    fireEvent.change(within(form).getByLabelText('Percent off'), { target: { value: '150' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create coupon' }));
    expect(await within(form).findByText(/Enter a percentage from 0.01 to 100/)).toBeTruthy();
    expect(requests.some((r) => r.method === 'POST')).toBe(false);

    fireEvent.change(within(form).getByLabelText('Percent off'), { target: { value: '15' } });
    fireEvent.change(within(form).getByLabelText(/Maximum discount/), { target: { value: '200' } });
    fireEvent.change(within(form).getByLabelText('Theatre'), {
      target: { value: '0190f0a0-0000-7000-8000-0000000000a1' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Create coupon' }));
    expect(await screen.findByText('WEEKEND is saved.')).toBeTruthy();
    expect(requests.find((r) => r.method === 'POST')!.body).toMatchObject({
      code: 'WEEKEND',
      discount: { type: 'PERCENT', percentBps: 1500, maxDiscountMinor: 20000 },
      venueId: '0190f0a0-0000-7000-8000-0000000000a1',
      status: 'ACTIVE',
    });
  });

  it('shows a server field error on the field', async () => {
    setup({
      'POST /api/v1/admin/coupons': problem(409, 'NAME_TAKEN', {
        fields: [{ path: 'code', message: 'Another coupon already uses this code' }],
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New coupon' }));
    const form = screen.getByRole('form', { name: 'New coupon' });
    fireEvent.change(within(form).getByLabelText(/^Code/), { target: { value: 'WELCOME10' } });
    fireEvent.change(within(form).getByLabelText('Percent off'), { target: { value: '10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create coupon' }));
    expect(await within(form).findByText('Another coupon already uses this code')).toBeTruthy();
  });

  it('edits an existing coupon and deactivates after confirming', async () => {
    const requests = setup({
      'PATCH /api/v1/admin/coupons/c1': (req: MockRequest) => ({
        body: { ...COUPON, ...(req.body as object) },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit WELCOME10' }));
    const form = screen.getByRole('form', { name: 'Edit WELCOME10' });
    expect(within(form).getByLabelText<HTMLInputElement>('Percent off').value).toBe('10');
    fireEvent.change(within(form).getByLabelText('Percent off'), { target: { value: '12' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await screen.findByText('WELCOME10 is saved.');
    const edit = requests.find((r) => r.method === 'PATCH')!;
    expect(edit.body).toMatchObject({ discount: { percentBps: 1200 } });
    expect(edit.body).not.toHaveProperty('status');

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Deactivate' })).getByRole('button', {
        name: 'Deactivate',
      }),
    );
    await waitFor(() =>
      expect(requests.filter((r) => r.method === 'PATCH').at(-1)!.body).toEqual({
        status: 'INACTIVE',
      }),
    );
  });

  it('invites creating the first coupon', async () => {
    setup({ 'GET /api/v1/admin/coupons': { body: { items: [], nextCursor: null } } });
    expect(await screen.findByText('No coupons yet')).toBeTruthy();
  });
});
