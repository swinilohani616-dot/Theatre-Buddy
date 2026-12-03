import type { FakeWebhookDelivery } from './fake-payment.provider.js';

/**
 * Delivers the FAKE provider's webhooks back to our own webhook endpoint logic, as a real
 * provider would call `POST /payments/webhooks/fake` (development and tests only).
 * Deliveries are asynchronous (after the current call returns), like real webhooks.
 * Tests can `pause()` it to deliver events themselves (duplicates, out of order).
 */
export class FakeWebhookLoopback {
  private handler: ((delivery: FakeWebhookDelivery) => Promise<unknown>) | undefined;
  private paused = false;
  private readonly inFlight = new Set<Promise<unknown>>();

  attach(handler: (delivery: FakeWebhookDelivery) => Promise<unknown>): void {
    this.handler = handler;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  /** Used as the FAKE provider's `onDelivery`. */
  readonly receive = (delivery: FakeWebhookDelivery): void => {
    const handler = this.handler;
    if (this.paused || !handler) return;
    const task: Promise<unknown> = new Promise((resolve) => setImmediate(resolve))
      .then(() => handler(delivery))
      .catch(() => undefined)
      .finally(() => this.inFlight.delete(task));
    this.inFlight.add(task);
  };

  /** Waits for every delivery started so far (tests, shutdown). */
  async settled(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight]);
  }
}
