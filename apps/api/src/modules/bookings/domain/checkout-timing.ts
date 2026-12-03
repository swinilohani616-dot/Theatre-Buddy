/**
 * Checkout timings (docs/07 §2). The database clock decides every expiry; these are only the
 * durations.
 */

/** Payment window: the booking must be paid within 7 minutes of checkout. */
export const PAYMENT_WINDOW_SECONDS = 7 * 60;

/** Seats stay held 2 minutes past the payment deadline to absorb slow webhooks. */
export const WEBHOOK_GRACE_SECONDS = 2 * 60;

/** No hold lives longer than 20 minutes after it was created, checkout included. */
export const HOLD_LIFETIME_CAP_SECONDS = 20 * 60;

/**
 * While the provider still reports a payment as PROCESSING, the booking-expiry job waits this
 * long past deadline + grace before expiring anyway (a later success is then a late payment).
 */
export const PROCESSING_PATIENCE_SECONDS = 10 * 60;
