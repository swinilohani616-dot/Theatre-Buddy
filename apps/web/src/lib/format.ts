/**
 * Display formatting. Show times are always shown in the theatre's time zone (the time
 * printed on the ticket), never the visitor's device time zone.
 */

const LOCALE = 'en-IN';

/** "8:30 pm" in the given time zone. */
export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(iso))
    .toLowerCase();
}

/** "Sat 20 Dec" for a YYYY-MM-DD calendar date. */
export function formatDate(date: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** "Sat 20 Dec, 8:30 pm" for an instant, in the given time zone. */
export function formatDateTime(iso: string, timeZone: string): string {
  const date = new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
  return `${date}, ${formatTime(iso, timeZone)}`;
}

/** "2h 8m" */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The next `count` calendar dates starting today in a time zone. */
export function upcomingDates(timeZone: string, count: number, now: Date = new Date()): string[] {
  const today = todayIn(timeZone, now);
  return Array.from({ length: count }, (_, i) => addDays(today, i));
}

/** "Today", "Tomorrow" or "Sat 20 Dec". */
export function relativeDayLabel(date: string, timeZone: string, now: Date = new Date()): string {
  const today = todayIn(timeZone, now);
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return formatDate(date);
}

/** The browser's IANA time zone, used before a city is chosen. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
