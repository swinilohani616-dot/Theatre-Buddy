import { authResponseSchema, type AuthResponse, type User } from '@theatre-buddy/contracts';
import { useSyncExternalStore } from 'react';
import { ApiError, apiRequest, configureAuth } from '../api/client';

/**
 * Client-side session (docs/08 §1). The access token lives only in memory, never in
 * localStorage, so injected scripts cannot read it from storage. The refresh token is an
 * HttpOnly cookie the page cannot see at all; it is exchanged for a new access token on
 * page load and whenever the access token expires.
 */

export type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

export interface SessionState {
  status: SessionStatus;
  user: User | null;
}

/** Sent with cookie-authenticated requests; the API rejects them without it (CSRF defence). */
export const CSRF_HEADERS = { 'X-Requested-With': 'theatre-buddy' };

let state: SessionState = { status: 'unknown', user: null };
let accessToken: string | null = null;
const listeners = new Set<() => void>();

function setState(next: SessionState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function applyAuthResponse(response: AuthResponse): void {
  accessToken = response.accessToken;
  setState({ status: 'authenticated', user: response.user });
}

export function setUser(user: User): void {
  if (state.status === 'authenticated') setState({ status: 'authenticated', user });
}

export function clearSession(): void {
  accessToken = null;
  setState({ status: 'anonymous', user: null });
}

export function getSession(): SessionState {
  return state;
}

export function getAccessToken(): string | null {
  return accessToken;
}

let inFlight: Promise<boolean> | null = null;

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers share one
 * request (single flight), so a burst of expired requests causes only one refresh.
 * Resolves false, and marks the session anonymous, when there is no valid session.
 */
export function refreshSession(): Promise<boolean> {
  inFlight ??= (async () => {
    try {
      const response = await apiRequest('/api/v1/auth/refresh', authResponseSchema, {
        method: 'POST',
        headers: CSRF_HEADERS,
      });
      applyAuthResponse(response);
      return true;
    } catch (error) {
      // A network failure is not proof of being signed out: keep the current user.
      if (
        error instanceof ApiError &&
        error.code === 'NETWORK_ERROR' &&
        state.status === 'authenticated'
      ) {
        return false;
      }
      clearSession();
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

configureAuth({ getAccessToken, refresh: refreshSession });

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook: the current session, re-rendering on sign-in and sign-out. */
export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

/** Test helper: reset module state between tests. */
export function resetSessionForTests(): void {
  accessToken = null;
  inFlight = null;
  state = { status: 'unknown', user: null };
}
