/**
 * Ticket price rules for the Bengaluru catalog.
 *
 * Inputs are researched weekday / weekend bands per seat class (bengaluru-venues.ts), in
 * rupees, GST included, as Indian booking sites display them. Bengaluru cinemas price
 * dynamically; these simple rules approximate that (ASSUMED, from the research notes):
 *   - weekend price from Friday 17:00 through Sunday ("Fri evening–Sun are priced higher");
 *   - weekday evening shows (from 18:00) +10 %;
 *   - morning shows (before 12:00) −10 % ("morning shows are often cheaper");
 *   - single screens keep flat weekday / weekend prices;
 *   - results are rounded to the nearest ₹10.
 *
 * Karnataka's ₹200 cap (notified 12 Sep 2025) was stayed by the High Court on 23 Sep 2025 and
 * the stay was not lifted as of the latest report found (8 Jul 2026), so it is NOT applied.
 */

export interface PriceBand {
  /** Rupees, GST included. */
  weekday: number;
  weekend: number;
}

export const PRICE_RULES = {
  weekendStartsFriday: '17:00',
  eveningFrom: '18:00',
  eveningUpliftPct: 10,
  morningBefore: '12:00',
  morningDiscountPct: 10,
  roundToRupees: 10,
} as const;

/** Day of week for a local calendar date (0 = Sunday). */
export function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isWeekendShow(date: string, time: string): boolean {
  const day = dayOfWeek(date);
  return day === 0 || day === 6 || (day === 5 && time >= PRICE_RULES.weekendStartsFriday);
}

/** Seat price in rupees for a show starting at local `date` `time` ("HH:MM"). */
export function seatPriceRupees(
  band: PriceBand,
  show: { date: string; time: string; dynamicPricing: boolean },
): number {
  const weekend = isWeekendShow(show.date, show.time);
  let price = weekend ? band.weekend : band.weekday;
  if (show.dynamicPricing) {
    if (!weekend && show.time >= PRICE_RULES.eveningFrom) {
      price *= 1 + PRICE_RULES.eveningUpliftPct / 100;
    }
    if (show.time < PRICE_RULES.morningBefore) price *= 1 - PRICE_RULES.morningDiscountPct / 100;
  }
  return Math.round(price / PRICE_RULES.roundToRupees) * PRICE_RULES.roundToRupees;
}

/** Same, in paise (the API stores minor units). */
export function seatPriceMinor(
  band: PriceBand,
  show: { date: string; time: string; dynamicPricing: boolean },
): number {
  return seatPriceRupees(band, show) * 100;
}
