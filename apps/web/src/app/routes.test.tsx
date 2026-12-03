import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { READY, renderRoute, stubReadiness } from '../test/render';

describe('app shell and routing', () => {
  it('renders the home page inside the layout', async () => {
    stubReadiness(READY);
    renderRoute('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Movies and cinemas' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'See the screen from your seat before you book.' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Theatre Buddy home' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeTruthy();
    // Footer status link resolves from the API readiness response.
    expect(await screen.findByRole('link', { name: 'Service online' })).toBeTruthy();
  });

  it('shows the footer as offline when the API is unreachable', async () => {
    stubReadiness(null);
    renderRoute('/');
    expect(await screen.findByRole('link', { name: 'Service offline' })).toBeTruthy();
  });

  it('renders a helpful page for unknown addresses', () => {
    stubReadiness(READY);
    renderRoute('/no-such-page');
    expect(screen.getByRole('heading', { name: "This page doesn't exist" })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to the home page' }).getAttribute('href')).toBe(
      '/',
    );
  });
});
