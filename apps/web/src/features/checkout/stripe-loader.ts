/**
 * Loads Stripe.js from js.stripe.com (Stripe requires loading it from there for PCI
 * compliance; no npm dependency is needed). Only the small part of the API we use is typed.
 * Card details are entered into Stripe's own iframe and never reach our servers.
 */

export interface StripeElement {
  mount(target: HTMLElement): void;
  destroy(): void;
}

export interface StripeElements {
  create(type: 'payment'): StripeElement;
}

export interface StripeClient {
  elements(options: { clientSecret: string; appearance?: Record<string, unknown> }): StripeElements;
  confirmPayment(options: {
    elements: StripeElements;
    confirmParams: { return_url: string };
  }): Promise<{ error?: { message?: string } }>;
}

type StripeFactory = (publishableKey: string) => StripeClient;

export const STRIPE_JS_URL = 'https://js.stripe.com/v3';

let loading: Promise<StripeFactory> | null = null;

function factoryFromWindow(): StripeFactory | undefined {
  return (window as unknown as { Stripe?: StripeFactory }).Stripe;
}

/** Resolves with `window.Stripe` once the script has loaded (loaded at most once). */
export function loadStripe(): Promise<StripeFactory> {
  const existing = factoryFromWindow();
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise<StripeFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = STRIPE_JS_URL;
    script.async = true;
    script.onload = () => {
      const factory = factoryFromWindow();
      if (factory) resolve(factory);
      else reject(new Error('Stripe.js loaded without defining Stripe'));
    };
    script.onerror = () => {
      loading = null;
      reject(new Error('Could not load Stripe.js'));
    };
    document.head.appendChild(script);
  });
  return loading;
}
