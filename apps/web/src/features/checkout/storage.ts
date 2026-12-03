/**
 * Idempotency keys for the checkout flow, kept in sessionStorage (this tab only) so a retry
 * after a lost response, or a reload while a request was in flight, repeats the same attempt
 * instead of creating a second booking or payment.
 */

const bookingAttemptKey = (holdId: string) => `tb:booking-attempt:${holdId}`;
const paymentAttemptKey = (bookingId: string) => `tb:payment-attempt:${bookingId}`;
const cancelAttemptKey = (bookingId: string) => `tb:cancel-attempt:${bookingId}`;

interface Attempt {
  key: string;
  /** What the attempt was for; a different request gets a new key. */
  fingerprint: string;
}

function readAttempt(storageKey: string): Attempt | undefined {
  try {
    const raw = sessionStorage.getItem(storageKey);
    const parsed = raw ? (JSON.parse(raw) as Partial<Attempt>) : undefined;
    return typeof parsed?.key === 'string' && typeof parsed.fingerprint === 'string'
      ? (parsed as Attempt)
      : undefined;
  } catch {
    return undefined;
  }
}

function keyFor(storageKey: string, fingerprint: string): string {
  const existing = readAttempt(storageKey);
  if (existing && existing.fingerprint === fingerprint) return existing.key;
  const key = crypto.randomUUID();
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ key, fingerprint }));
  } catch {
    // Storage disabled: the attempt still works, it just won't survive a reload.
  }
  return key;
}

function forget(storageKey: string): void {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}

/** Key for "Pay" on the checkout page: same hold, coupon and total → same key. */
export const bookingKeyFor = (holdId: string, couponCode: string | null, totalMinor: number) =>
  keyFor(bookingAttemptKey(holdId), `${couponCode ?? ''}|${totalMinor}`);
export const clearBookingKey = (holdId: string) => forget(bookingAttemptKey(holdId));

/** Key for the booking's current payment attempt; cleared to start a new attempt. */
export const paymentKeyFor = (bookingId: string) => keyFor(paymentAttemptKey(bookingId), 'pay');
export const clearPaymentKey = (bookingId: string) => forget(paymentAttemptKey(bookingId));

export const cancelKeyFor = (bookingId: string) => keyFor(cancelAttemptKey(bookingId), 'cancel');
export const clearCancelKey = (bookingId: string) => forget(cancelAttemptKey(bookingId));
