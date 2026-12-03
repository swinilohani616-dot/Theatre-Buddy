import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadStripe, STRIPE_JS_URL } from './stripe-loader';

afterEach(() => {
  delete (window as unknown as { Stripe?: unknown }).Stripe;
  document.head.querySelectorAll('script').forEach((s) => s.remove());
});

describe('loadStripe', () => {
  it('uses Stripe.js when it is already on the page', async () => {
    const factory = vi.fn();
    (window as unknown as { Stripe: unknown }).Stripe = factory;
    await expect(loadStripe()).resolves.toBe(factory);
    expect(document.head.querySelector('script')).toBeNull();
  });

  it('adds the script from js.stripe.com once and resolves when it loads', async () => {
    const first = loadStripe();
    const second = loadStripe();
    const scripts = document.head.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0]!.src).toBe(STRIPE_JS_URL);
    const factory = vi.fn();
    (window as unknown as { Stripe: unknown }).Stripe = factory;
    scripts[0]!.dispatchEvent(new Event('load'));
    await expect(first).resolves.toBe(factory);
    await expect(second).resolves.toBe(factory);
  });
});
