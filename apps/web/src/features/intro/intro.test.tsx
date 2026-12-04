import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOVIE, page, PUNE, VENUE } from '../../test/fixtures';
import { mockApi, renderRoute } from '../../test/render';
import { INTRO_SEEN_KEY, shouldShowIntro } from './intro-state';

function api() {
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    'GET /api/v1/events': { body: page([MOVIE]) },
    'GET /api/v1/venues': { body: page([VENUE]) },
  });
}

describe('shouldShowIntro', () => {
  beforeEach(() => sessionStorage.removeItem(INTRO_SEEN_KEY));

  it('shows on entry at the home page, once per tab', () => {
    expect(shouldShowIntro('/', '')).toBe(true);
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    expect(shouldShowIntro('/', '')).toBe(false);
  });

  it('never interrupts deep links such as a show or a sign-in return', () => {
    expect(shouldShowIntro('/shows/abc', '?view=C5')).toBe(false);
    expect(shouldShowIntro('/login', '?next=%2Fshows%2Fabc')).toBe(false);
    expect(shouldShowIntro('/bookings/1/pending', '')).toBe(false);
  });

  it('replays with ?intro', () => {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    expect(shouldShowIntro('/', '?intro')).toBe(true);
  });
});

describe('IntroExperience', () => {
  beforeEach(() => sessionStorage.removeItem(INTRO_SEEN_KEY));

  it('is the first screen at the home page, with the site behind it inert', () => {
    api();
    renderRoute('/');
    const intro = screen.getByRole('region', { name: 'Welcome to Theatre Buddy' });
    expect(intro.textContent).toContain('A NEW WAY TO EXPERIENCE CINEMA');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Beyond the Screen. Into the Experience.' }),
    ).toBeTruthy();
    expect(intro.textContent).toContain(
      'Discover your perfect seat. Experience your cinema before the movie begins.',
    );
    // The site is rendered (and loading) behind the intro, but hidden and not focusable.
    const shell = document.querySelector('#main')!.parentElement!;
    expect(shell.hasAttribute('inert')).toBe(true);
    expect(shell.getAttribute('aria-hidden')).toBe('true');
  });

  it('enters the site and remembers it for this tab', async () => {
    api();
    renderRoute('/');
    fireEvent.click(screen.getByRole('button', { name: 'ENTER THE EXPERIENCE' }));
    expect(sessionStorage.getItem(INTRO_SEEN_KEY)).toBe('1');
    await waitFor(
      () => expect(screen.queryByRole('region', { name: 'Welcome to Theatre Buddy' })).toBeNull(),
      { timeout: 5000 },
    );
    const shell = document.querySelector('#main')!.parentElement!;
    expect(shell.hasAttribute('inert')).toBe(false);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Movies and cinemas in Pune' }),
    ).toBeTruthy();
  });

  it('does not appear on a deep link', () => {
    api();
    renderRoute('/movies');
    expect(screen.queryByRole('region', { name: 'Welcome to Theatre Buddy' })).toBeNull();
  });
});
