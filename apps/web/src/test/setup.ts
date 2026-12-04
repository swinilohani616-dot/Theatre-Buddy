import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetSessionForTests } from '../auth/session';
import { INTRO_SEEN_KEY } from '../features/intro/intro-state';
import { setLiveSocketFactory } from '../realtime/live-socket';
import { FakeSocket } from './fake-socket';

// jsdom does not implement scrolling; React Router's <ScrollRestoration> calls it on navigation.
window.scrollTo = () => {};

// Tests never open real sockets. By default the live connection simply never connects
// (the page keeps polling); realtime tests install their own FakeSocket.
beforeEach(() => {
  setLiveSocketFactory(() => new FakeSocket());
  // The animated introduction is covered by its own tests (features/intro); elsewhere the
  // visitor has already entered, so pages render as they do after the intro.
  sessionStorage.setItem(INTRO_SEEN_KEY, '1');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetSessionForTests();
  localStorage.clear();
  sessionStorage.clear();
});
