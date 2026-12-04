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

describe('IntroSequence', () => {
  beforeEach(() => sessionStorage.removeItem(INTRO_SEEN_KEY));

  const region = () => screen.queryByRole('region', { name: 'Welcome to Theatre Buddy' });
  const gone = () => waitFor(() => expect(region()).toBeNull(), { timeout: 5000 });

  it('is the first screen at the home page, with the site behind it inert', () => {
    api();
    renderRoute('/');
    const intro = region()!;
    expect(
      screen.getByRole('heading', { level: 1, name: 'Beyond the Screen. Into the Experience.' }),
    ).toBeTruthy();
    expect(intro.textContent).toContain(
      'Discover your perfect seat. Experience your cinema before the movie begins.',
    );
    // The booking card plays first; the way in waits for the end of the sequence.
    expect(intro.textContent).toContain("Tonight's show");
    expect(screen.queryByRole('button', { name: 'ENTER THE EXPERIENCE' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip intro' })).toBeTruthy();
    // The site is rendered (and loading) behind the intro, but hidden and not focusable.
    const shell = document.querySelector('#main')!.parentElement!;
    expect(shell.hasAttribute('inert')).toBe(true);
    expect(shell.getAttribute('aria-hidden')).toBe('true');
  });

  it('skips to the end on any key, then enters the site and remembers it for this tab', async () => {
    api();
    renderRoute('/');
    fireEvent.keyDown(window, { key: ' ' });
    // Without WebGL (jsdom) the ending is the headline over the 2D background.
    expect(region()!.getAttribute('data-phase')).toBe('done');
    expect(region()!.getAttribute('data-ending')).toBe('2d');
    fireEvent.click(screen.getByRole('button', { name: 'ENTER THE EXPERIENCE' }));
    await gone();
    expect(sessionStorage.getItem(INTRO_SEEN_KEY)).toBe('1');
    const shell = document.querySelector('#main')!.parentElement!;
    expect(shell.hasAttribute('inert')).toBe(false);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Movies and cinemas in Pune' }),
    ).toBeTruthy();
  });

  it('"Skip intro" goes straight to the site', async () => {
    api();
    renderRoute('/');
    fireEvent.click(screen.getByRole('button', { name: 'Skip intro' }));
    expect(sessionStorage.getItem(INTRO_SEEN_KEY)).toBe('1');
    await gone();
  });

  it('a click outside the buttons also skips to the end', () => {
    api();
    renderRoute('/');
    fireEvent.click(region()!);
    expect(region()!.getAttribute('data-phase')).toBe('done');
    expect(screen.getByRole('button', { name: 'ENTER THE EXPERIENCE' })).toBeTruthy();
  });

  it('does not appear on a deep link', () => {
    api();
    renderRoute('/movies');
    expect(region()).toBeNull();
  });
});
