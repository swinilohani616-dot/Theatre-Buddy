import { screen, waitFor, within } from '@testing-library/react';
import type { User } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse, refreshSession } from '../../auth/session';
import { PUNE, USER } from '../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../test/render';

function signIn(role: User['role']) {
  applyAuthResponse({ user: { ...USER, role }, accessToken: 'access-token', expiresIn: 900 });
}

function setup(path: string) {
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
  });
  return renderRoute(path);
}

const adminNav = () => screen.findByRole('navigation', { name: 'Admin' });

describe('admin area access', () => {
  it('sends signed-out visitors to sign in', async () => {
    mockApi({ 'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID') });
    await refreshSession();
    const { router } = setup('/admin/shows');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent('/admin/shows')}`);
  });

  it('turns customers away', async () => {
    signIn('CUSTOMER');
    setup('/admin');
    expect(
      await screen.findByRole('heading', { name: "You don't have access to admin" }),
    ).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Admin' })).toBeNull();
  });

  it('gives platform admins every section', async () => {
    signIn('PLATFORM_ADMIN');
    setup('/admin/users');
    const nav = await adminNav();
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Overview', 'Theatres', 'Shows', 'Bookings', 'Coupons', 'Users', 'Audit log']);
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Admin' })).toBeTruthy();
  });

  it('shows staff only the theatre sections', async () => {
    signIn('STAFF');
    setup('/admin');
    const nav = await adminNav();
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Overview', 'Theatres', 'Shows', 'Bookings']);
  });
});
