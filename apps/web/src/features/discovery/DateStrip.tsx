import { useRef, type KeyboardEvent } from 'react';
import { relativeDayLabel } from '../../lib/format';

const LOCALE = 'en-IN';

function parts(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const fmt = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' }).format(d);
  return {
    weekday: fmt({ weekday: 'short' }),
    day: fmt({ day: 'numeric' }),
    month: fmt({ month: 'short' }),
    full: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
  };
}

/** Accessible name of a date button: "Today, Friday 4 December". */
export function dateButtonLabel(date: string, timeZone: string, now?: Date): string {
  const relative = relativeDayLabel(date, timeZone, now);
  const { full } = parts(date);
  return relative === 'Today' || relative === 'Tomorrow' ? `${relative}, ${full}` : full;
}

/**
 * The horizontal date strip: day name, date and month for the next few days. One tab stop;
 * arrow keys, Home and End move between days and choose them (like tabs with automatic
 * activation). The chosen day carries `aria-current="date"`.
 */
export function DateStrip({
  dates,
  selected,
  timeZone,
  onSelect,
  className = '',
}: {
  dates: string[];
  selected: string;
  timeZone: string;
  onSelect: (date: string) => void;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = dates.length - 1;
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? Math.min(index + 1, last)
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? Math.max(index - 1, 0)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onSelect(dates[next]!);
  };

  return (
    <div
      role="group"
      aria-label="Choose a date"
      className={`-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 ${className}`}
    >
      {dates.map((date, index) => {
        const active = date === selected;
        const relative = relativeDayLabel(date, timeZone);
        const { weekday, day, month } = parts(date);
        return (
          <button
            key={date}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            aria-current={active ? 'date' : undefined}
            aria-label={dateButtonLabel(date, timeZone)}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(date)}
            onKeyDown={(event) => move(event, index)}
            className={`flex min-h-18 w-16 shrink-0 flex-col items-center justify-center rounded-md border font-ui leading-tight transition-colors duration-200 ${
              active
                ? 'border-gold bg-gold text-night'
                : 'border-transparent text-ink hover:border-line hover:text-gold-soft'
            }`}
          >
            <span className={`text-xs ${active ? 'text-night/80' : 'text-ink-muted'}`}>
              {relative === 'Today' ? 'Today' : weekday}
            </span>
            <span className="font-display text-2xl tabular">{day}</span>
            <span className={`text-xs ${active ? 'text-night/80' : 'text-ink-muted'}`}>
              {month}
            </span>
          </button>
        );
      })}
    </div>
  );
}
