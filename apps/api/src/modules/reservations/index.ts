/**
 * Public facade of the reservations module. Other modules (payments, ticketing, the worker)
 * import from here only, never from the module's internals (docs/02 §3).
 */
export { ReservationsModule } from './reservations.module.js';

// Use cases (also used by the HTTP controller).
export {
  createHold,
  type CreateHoldInput,
  type CreateHoldResult,
} from './application/create-hold.js';
export { replaceHoldSeats } from './application/replace-hold-seats.js';
export { extendHold } from './application/extend-hold.js';
export { releaseHold } from './application/release-hold.js';
export { getHold, findMyHold } from './application/get-hold.js';

// Booking flow (Phase 7): run inside `inReservationTransaction`.
export {
  convertHoldToBooking,
  lockHoldForCheckout,
  moveHoldToCheckout,
  releaseHoldForBooking,
  type CheckoutHold,
} from './application/hold-lifecycle.js';
export { inReservationTransaction, type TxClient } from './infrastructure/transaction.js';

// Jobs run by the worker.
export { sweepExpiredHolds, type SweepResult } from './jobs/hold-sweeper.job.js';
export { findInvariantViolations, type InvariantViolation } from './jobs/invariant-checker.job.js';
