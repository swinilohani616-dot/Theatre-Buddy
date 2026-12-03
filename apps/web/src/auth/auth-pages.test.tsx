import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, problem, renderRoute } from '../test/render';
import { PUNE, USER } from '../test/fixtures';
import { applyAuthResponse, refreshSession } from './session';

const authOk = (user = USER) => ({ body: { user, accessToken: 'tok', expiresIn: 900 } });
const base = {
  'GET /api/v1/cities': { body: [PUNE] },
  'GET /api/v1/events': { body: { items: [], nextCursor: null } },
};

function fill(label: RegExp | string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('LoginPage', () => {
  it('validates on the client before calling the API', async () => {
    const requests = mockApi(base);
    renderRoute('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(requests.some((r) => r.path === '/api/v1/auth/login')).toBe(false);
  });

  it('shows the server message for wrong credentials', async () => {
    mockApi({
      ...base,
      'POST /api/v1/auth/login': problem(401, 'INVALID_CREDENTIALS', {
        title: 'The email or password is incorrect',
      }),
    });
    renderRoute('/login');
    fill('Email', 'asha@example.com');
    fill('Password', 'wrong-password');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The email or password is incorrect',
    );
  });

  it('signs in, returns to the requested page and shows the user in the header', async () => {
    const requests = mockApi({ ...base, 'POST /api/v1/auth/login': authOk() });
    const { router } = renderRoute('/login?next=%2Faccount');
    fill('Email', ' asha@example.com ');
    fill('Password', 'velvet-curtain-42');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/account'));
    expect(await screen.findByRole('button', { name: /^Account menu for Asha/ })).toBeTruthy();
    const login = requests.find((r) => r.path === '/api/v1/auth/login');
    expect(login?.body).toEqual({ email: 'asha@example.com', password: 'velvet-curtain-42' });
  });

  it('refuses to redirect to other sites after sign-in', async () => {
    mockApi({ ...base, 'POST /api/v1/auth/login': authOk() });
    const { router } = renderRoute('/login?next=%2F%2Fevil.example');
    fill('Email', 'asha@example.com');
    fill('Password', 'velvet-curtain-42');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('RegisterPage', () => {
  it('applies the shared password policy before submitting', async () => {
    const requests = mockApi(base);
    renderRoute('/register');
    fill('Full name', 'Asha Rao');
    fill('Email', 'asha@example.com');
    fill(/^Password/, 'password123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/too common/)).toBeTruthy();
    expect(requests.some((r) => r.path === '/api/v1/auth/register')).toBe(false);
  });

  it('puts the server "email taken" error on the email field', async () => {
    mockApi({
      ...base,
      'POST /api/v1/auth/register': problem(409, 'EMAIL_TAKEN', {
        fields: [{ path: 'email', message: 'An account with this email already exists' }],
      }),
    });
    renderRoute('/register');
    fill('Full name', 'Asha Rao');
    fill('Email', 'asha@example.com');
    fill(/^Password/, 'velvet-curtain-42');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('An account with this email already exists')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('account page', () => {
  it('sends signed-out visitors to sign in, remembering where they were going', async () => {
    mockApi({ ...base, 'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID') });
    await refreshSession();
    const { router } = renderRoute('/account');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe('?next=%2Faccount');
  });

  it('saves profile changes and signs out', async () => {
    const requests = mockApi({
      ...base,
      'PATCH /api/v1/me': ({ body }) => ({ body: { ...USER, ...(body as object) } }),
      'POST /api/v1/auth/logout': { status: 204, body: null },
    });
    applyAuthResponse({ user: USER, accessToken: 'tok', expiresIn: 900 });
    const { router } = renderRoute('/account');

    fill('Full name', 'Asha R.');
    fill(/^Phone/, '+919800000001');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Profile saved')).toBeTruthy();
    expect(requests.find((r) => r.method === 'PATCH')?.body).toEqual({
      fullName: 'Asha R.',
      phone: '+919800000001',
    });
    expect(requests.find((r) => r.method === 'PATCH')?.headers.Authorization).toBe('Bearer tok');

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeTruthy();
    const logout = requests.find((r) => r.path === '/api/v1/auth/logout');
    expect(logout?.headers['X-Requested-With']).toBe('theatre-buddy');
  });

  it('rejects an invalid phone number without calling the API', async () => {
    const requests = mockApi(base);
    applyAuthResponse({ user: USER, accessToken: 'tok', expiresIn: 900 });
    renderRoute('/account');
    fill(/^Phone/, '12345');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText(/international format/i, { selector: 'p.text-danger' }),
    ).toBeTruthy();
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false);
  });
});
