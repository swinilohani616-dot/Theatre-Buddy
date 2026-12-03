import { formatMoney, type SalesByCurrency } from '@theatre-buddy/contracts';

/** "42 %", or an en dash when there is nothing to divide by. */
export function percent(value: number | null): string {
  return value === null ? '–' : `${Math.round(value * 100)} %`;
}

export const money = (amountMinor: number, currency: string) =>
  formatMoney({ amountMinor, currency });

/** "Mon 1" style short day label for a YYYY-MM-DD date. */
export function shortDay(date: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Bar heights as fractions of the busiest day (0 when there were no sales at all). */
export function barHeights(days: SalesByCurrency['days']): number[] {
  const max = Math.max(0, ...days.map((d) => d.grossMinor));
  return days.map((d) => (max > 0 ? d.grossMinor / max : 0));
}

/** "18 of 62 seats" plus the share. */
export function occupancyText(booked: number, capacity: number): string {
  return capacity > 0 ? `${booked} of ${capacity} seats` : 'Not on sale yet';
}
