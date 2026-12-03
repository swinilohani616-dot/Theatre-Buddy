import type { LiveSocket } from '../realtime/live-socket';

type Listener = (...args: unknown[]) => void;

/**
 * An in-memory stand-in for the Socket.IO client. Tests play the server: `serverConnect`,
 * `serverEmit`, `serverDisconnect`, and `acks` answer client events that expect a reply.
 */
export class FakeSocket implements LiveSocket {
  connected = false;
  readonly emitted: { event: string; payload: unknown }[] = [];
  /** Replies to client events sent with an acknowledgement callback. */
  readonly acks: Record<string, (payload: unknown) => unknown> = {};
  private readonly listeners = new Map<string, Set<Listener>>();

  on(event: string, listener: (...args: never[]) => void): this {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener as Listener);
    this.listeners.set(event, set);
    return this;
  }

  off(event: string, listener: (...args: never[]) => void): this {
    this.listeners.get(event)?.delete(listener as Listener);
    return this;
  }

  emit(event: string, ...args: unknown[]): this {
    const [payload, ack] = args;
    this.emitted.push({ event, payload });
    const reply = this.acks[event];
    if (typeof ack === 'function' && reply) {
      queueMicrotask(() => (ack as Listener)(reply(payload)));
    }
    return this;
  }

  disconnect(): this {
    this.connected = false;
    return this;
  }

  serverConnect(): void {
    this.connected = true;
    this.fire('connect');
  }

  serverDisconnect(): void {
    this.connected = false;
    this.fire('disconnect', 'transport close');
  }

  serverEmit(event: string, payload: unknown): void {
    this.fire(event, payload);
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  private fire(event: string, ...args: unknown[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}
