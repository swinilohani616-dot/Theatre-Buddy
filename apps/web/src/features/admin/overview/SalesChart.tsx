import type { SalesByCurrency } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { barHeights, money, shortDay } from './overview-format';

/**
 * Sales of the last 7 days as one series of bars (magnitude over time, single hue, one
 * axis). Each bar is focusable and shows its value on hover or focus; the same numbers are
 * available as a table for screen readers and anyone who prefers figures.
 */
export function SalesChart({ sales }: { sales: SalesByCurrency }) {
  const heights = barHeights(sales.days);
  const [active, setActive] = useState<number | null>(null);
  const shown = active === null ? null : sales.days[active]!;

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-sm text-projector-muted">
        Sales per day, last 7 days ({sales.currency})
      </figcaption>
      <p aria-live="polite" className="min-h-5 text-sm">
        {shown
          ? `${shortDay(shown.date)}: ${money(shown.grossMinor, sales.currency)} from ${shown.bookings} bookings, ${shown.tickets} tickets`
          : 'Point at a bar to see the day.'}
      </p>
      <div
        className="flex h-40 items-end gap-[2px] border-b border-house-600"
        onMouseLeave={() => setActive(null)}
      >
        {sales.days.map((day, i) => (
          <button
            key={day.date}
            type="button"
            aria-label={`${shortDay(day.date)}: ${money(day.grossMinor, sales.currency)}`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            // The hit target is the whole column; the bar inside is the mark.
            className="flex h-full flex-1 items-end focus-visible:outline-2 focus-visible:outline-aisle"
          >
            <span
              aria-hidden="true"
              className={`block w-full rounded-t-[4px] ${active === i ? 'bg-aisle' : 'bg-aisle/70'}`}
              style={{ height: `${Math.max(heights[i]! * 100, day.grossMinor > 0 ? 2 : 0)}%` }}
            />
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="flex gap-[2px] text-center text-xs text-projector-muted">
        {sales.days.map((day) => (
          <span key={day.date} className="flex-1">
            {shortDay(day.date)}
          </span>
        ))}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-projector-muted">Show as a table</summary>
        <table className="mt-2 w-full text-left">
          <caption className="sr-only">Sales per day ({sales.currency})</caption>
          <thead className="text-projector-muted">
            <tr>
              <th scope="col" className="py-1 font-medium">
                Day
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Sales
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Bookings
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Tickets
              </th>
            </tr>
          </thead>
          <tbody>
            {sales.days.map((day) => (
              <tr key={day.date} className="border-t border-house-700">
                <th scope="row" className="py-1 font-normal">
                  {shortDay(day.date)}
                </th>
                <td className="py-1 text-right tabular-nums">
                  {money(day.grossMinor, sales.currency)}
                </td>
                <td className="py-1 text-right tabular-nums">{day.bookings}</td>
                <td className="py-1 text-right tabular-nums">{day.tickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
