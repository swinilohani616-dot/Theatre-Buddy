import { MAX_SEATS_PER_BOOKING } from '@theatre-buddy/contracts';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../design-system/Button';
import { SEAT_PATH } from '../../design-system/SeatGlyph';
import { Sheet } from '../../design-system/Sheet';

const COUNTS = Array.from({ length: MAX_SEATS_PER_BOOKING }, (_, i) => i + 1);

interface SeatCountSheetProps {
  /** The count to start from (the remembered one, or a default). */
  initial: number;
  /** `together`: find the best block of seats for the group instead of picking by hand. */
  onChoose: (count: number, together: boolean) => void;
  onClose: () => void;
}

/**
 * "How many seats?" before the seat layout (booking-site flow): 1–10, then either pick seats
 * by hand or let the group finder suggest the best seats together. Built on the design
 * system's `Sheet` (bottom sheet on phones, dialog on larger screens, focus trap, Escape).
 */
export function SeatCountSheet({ initial, onChoose, onClose }: SeatCountSheetProps) {
  const [count, setCount] = useState(initial);
  const group = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);

  /** Arrow keys move through the numbers (one tab stop for the whole group). */
  function onCountKey(event: KeyboardEvent<HTMLButtonElement>) {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(MAX_SEATS_PER_BOOKING, Math.max(1, count + step));
    setCount(next);
    group.current?.querySelector<HTMLButtonElement>(`[data-count="${next}"]`)?.focus();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="How many seats?"
      description="You can change this later from the seat map."
      initialFocus={selected}
      footer={
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button size="lg" className="sm:flex-1" onClick={() => onChoose(count, false)}>
            Select {count === 1 ? '1 seat' : `${count} seats`}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="sm:flex-1"
            onClick={() => onChoose(count, true)}
          >
            {count === 1 ? 'Find the best seat' : `Find the best ${count} seats together`}
          </Button>
        </div>
      }
    >
      {/* As many seat glyphs as people: a quick visual check of the number. */}
      <div aria-hidden="true" className="flex h-12 items-end justify-center gap-1">
        {COUNTS.slice(0, count).map((n) => (
          <svg key={n} viewBox="0 0 24 24" className="size-8 text-signal">
            <path d={SEAT_PATH} fill="currentColor" stroke="var(--color-ink)" strokeWidth={1.2} />
          </svg>
        ))}
      </div>
      <div
        ref={group}
        role="radiogroup"
        aria-label="Number of seats"
        className="mt-4 grid grid-cols-5 gap-2"
      >
        {COUNTS.map((n) => (
          <button
            key={n}
            ref={n === initial ? selected : undefined}
            type="button"
            role="radio"
            aria-checked={n === count}
            tabIndex={n === count ? 0 : -1}
            data-count={n}
            onClick={() => setCount(n)}
            onKeyDown={onCountKey}
            className={`tabular flex h-11 items-center justify-center rounded-md border text-base font-semibold transition-colors duration-[120ms] ${
              n === count
                ? 'border-ink bg-ink text-paper'
                : 'border-line bg-paper text-ink hover:border-ink'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
