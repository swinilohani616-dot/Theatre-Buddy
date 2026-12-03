/**
 * Demo accounts for local development. They exist only in your local database; the catalog
 * itself (cinemas, films) is real Bengaluru data, see bengaluru-catalog.json.
 */

export const DEMO_PASSWORD_ENV = 'SEED_DEMO_PASSWORD';
export const DEFAULT_DEMO_PASSWORD = 'demo-velvet-seats';

export const DEMO_USERS = [
  { email: 'admin@theatrebuddy.test', fullName: 'Demo Admin', role: 'PLATFORM_ADMIN' as const },
  { email: 'manager@theatrebuddy.test', fullName: 'Demo Manager', role: 'STAFF' as const },
  { email: 'asha@theatrebuddy.test', fullName: 'Asha Rao (demo)', role: 'CUSTOMER' as const },
];

/** Show times are generated this many days ahead, starting today. */
export const DAYS_AHEAD = 7;
