import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetSessionForTests } from '../auth/session';
import { setLiveSocketFactory } from '../realtime/live-socket';
import { FakeSocket } from './fake-socket';

// jsdom does not implement scrolling; React Router's <ScrollRestoration> calls it on navigation.
window.scrollTo = () => {};

// Tests never open real sockets. By default the live connection simply never connects
// (the page keeps polling); realtime tests install their own FakeSocket.
beforeEach(() => {
  setLiveSocketFactory(() => new FakeSocket());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetSessionForTests();
  localStorage.clear();
  sessionStorage.clear();
});
