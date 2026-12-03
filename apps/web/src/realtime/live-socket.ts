import { LIVE_NAMESPACE, LIVE_SOCKET_PATH } from '@theatre-buddy/contracts';
import { io } from 'socket.io-client';
import { getAccessToken } from '../auth/session';

/**
 * The subset of a Socket.IO client socket the app uses, so tests can substitute a fake.
 */
export interface LiveSocket {
  readonly connected: boolean;
  on(event: string, listener: (...args: never[]) => void): unknown;
  off(event: string, listener: (...args: never[]) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  disconnect(): unknown;
}

export type LiveSocketFactory = () => LiveSocket;

/**
 * One shared connection to `/live` per tab (docs/04 §12). The access token is read on every
 * (re)connect, so a refreshed token is used after a reconnect. Socket.IO reconnects with
 * exponential backoff by itself.
 */
const defaultFactory: LiveSocketFactory = () =>
  io(LIVE_NAMESPACE, {
    path: LIVE_SOCKET_PATH,
    transports: ['websocket', 'polling'],
    auth: (callback) => callback({ token: getAccessToken() ?? '' }),
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 10_000,
  }) as unknown as LiveSocket; // the typed Socket.IO socket, seen through the subset we use

let factory: LiveSocketFactory = defaultFactory;
let socket: LiveSocket | undefined;
let users = 0;

/** Returns the shared socket, connecting on first use. Pair with `releaseLiveSocket`. */
export function acquireLiveSocket(): LiveSocket {
  users += 1;
  socket ??= factory();
  return socket;
}

/** Disconnects once the last user is gone. */
export function releaseLiveSocket(): void {
  users = Math.max(0, users - 1);
  if (users === 0 && socket) {
    socket.disconnect();
    socket = undefined;
  }
}

/** Emits with an acknowledgement, or resolves undefined after `timeoutMs`. */
export function emitWithAck<T>(
  live: LiveSocket,
  event: string,
  payload: unknown,
  timeoutMs = 5_000,
): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), timeoutMs);
    live.emit(event, payload, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

/** Tests replace the transport; `undefined` restores the real one. */
export function setLiveSocketFactory(next: LiveSocketFactory | undefined): void {
  socket?.disconnect();
  socket = undefined;
  users = 0;
  factory = next ?? defaultFactory;
}
