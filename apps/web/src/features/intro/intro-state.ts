/**
 * When the animated introduction is shown: on opening the site at its home page, once per
 * browser tab (sessionStorage). Deep links (a show, a sign-in return, a payment return)
 * go straight to their page, so booking state and navigation are never interrupted.
 * `/?intro` replays it.
 */
export const INTRO_SEEN_KEY = 'tb.introSeen';

export function shouldShowIntro(pathname: string, search: string): boolean {
  if (pathname !== '/') return false;
  if (new URLSearchParams(search).has('intro')) return true;
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) === null;
  } catch {
    return false; // storage blocked: never trap the visitor in the intro
  }
}

export function markIntroSeen(): void {
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Storage blocked: the intro simply shows again next time.
  }
}
