import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MOVIE, page, PUNE, VENUE } from '../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../test/render';

const HINDI = {
  ...MOVIE,
  id: '0190f0a0-0000-7000-8000-00000000e002',
  slug: 'monsoon-letters',
  title: 'Monsoon Letters',
  language: 'Hindi',
  releaseDate: '2026-11-27',
};

function setup(routes: Parameters<typeof mockApi>[0] = {}) {
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    'GET /api/v1/events': { body: page([MOVIE, HINDI]) },
    'GET /api/v1/venues': { body: page([VENUE]) },
    ...routes,
  });
  return renderRoute('/');
}

describe('HomePage', () => {
  it('names the city and lists films and cinemas in it', async () => {
    setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Movies and cinemas in Pune' }),
    ).toBeTruthy();
    const movies = await screen.findByRole('list', { name: 'Movies now showing' });
    expect(within(movies).getByRole('link', { name: /Monsoon Letters/ })).toBeTruthy();
    const cinemas = await screen.findByRole('list', { name: 'Cinemas in Pune' });
    expect(within(cinemas).getByRole('link', { name: /Galaxy Central/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Recliners' }).getAttribute('href')).toBe(
      '/theatres?amenities=RECLINERS',
    );
  });

  it('filters the poster row by language', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Hindi' }));
    expect(screen.getByRole('button', { name: 'Hindi' }).getAttribute('aria-pressed')).toBe('true');
    const movies = screen.getByRole('list', { name: 'Hindi movies now showing' });
    expect(within(movies).queryByRole('link', { name: /Midnight Projector/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All languages' }));
    expect(screen.getByRole('list', { name: 'Movies now showing' })).toBeTruthy();
  });

  it('runs an accessible banner carousel, newest film first', async () => {
    setup();
    const banner = await screen.findByRole('region', { name: 'Featured films' });
    expect(within(banner).getByRole('heading', { name: 'Monsoon Letters' })).toBeTruthy();
    fireEvent.click(within(banner).getByRole('button', { name: 'Next film' }));
    expect(within(banner).getByRole('heading', { name: 'The Midnight Projector' })).toBeTruthy();
    const dot = within(banner).getByRole('button', { name: 'Show Monsoon Letters' });
    fireEvent.click(dot);
    expect(dot.getAttribute('aria-current')).toBe('true');
    expect(
      within(banner).getByRole('link', { name: 'Book tickets for Monsoon Letters' }),
    ).toBeTruthy();
  });

  it('gives each section its own empty and error state', async () => {
    setup({
      'GET /api/v1/events': { body: page([]) },
      'GET /api/v1/venues': problem(500, 'INTERNAL', { title: 'An unexpected error occurred' }),
    });
    expect(await screen.findByText('No movies are on sale here yet')).toBeTruthy();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Featured films' })).toBeNull();
  });
});
