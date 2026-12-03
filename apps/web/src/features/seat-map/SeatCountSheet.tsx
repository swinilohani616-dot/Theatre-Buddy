import { MAX_SEATS_PER_BOOKING } from '@theatre-buddy/contracts';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../design-system/Button';
import { SEAT_PATH } from '../../design-system/SeatGlyph';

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
 * by hand or let the group finder suggest the best seats together. A modal sheet: a bottom
 * sheet on phones, a centred dialog on larger screens. Escape or the backdrop closes it.
 */
export function SeatCountSheet({ initial, onChoose, onClose }: SeatCountSheetProps) {
  const [count, setCount] = useState(initial);
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const restoreTo = useRef<Element | null>(null);

  useEffect(() => {
    restoreTo.current = document.activeElement;
    sheet.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
      if (restoreTo.current instanceof HTMLElement && restoreTo.current.isConnected) {
        restoreTo.current.focus({ preventScroll: true });
      }
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    // Keep keyboard focus inside the sheet while it is open.
    const focusable = [
      ...(sheet.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []),
    ].filter((el) => el.tabIndex >= 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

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
    sheet.current?.querySelector<HTMLButtonElement>(`[data-count="${next}"]`)?.focus();
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div aria-hidden="true" className="absolute inset-0 bg-ink/60" onClick={onClose} />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="relative flex w-full max-w-lg flex-col gap-6 rounded-t-[var(--radius-sheet)] border border-line bg-paper p-6 text-ink sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="font-display text-3xl">
            How many seats?
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 flex size-11 items-center justify-center rounded-md text-2xl text-ink-muted hover:bg-sunk hover:text-ink"
          >
            ×
          </button>
        </div>

        {/* As many seat glyphs as people: a quick visual check of the number. */}
        <div aria-hidden="true" className="flex h-10 items-end justify-center gap-1">
          {COUNTS.slice(0, count).map((n) => (
            <svg key={n} viewBox="0 0 24 24" className="size-8 text-signal">
              <path d={SEAT_PATH} fill="currentColor" stroke="var(--color-ink)" strokeWidth={1.2} />
            </svg>
          ))}
        </div>

        <div
          role="radiogroup"
          aria-label="Number of seats"
          className="grid grid-cols-5 gap-2 sm:grid-cols-10"
        >
          {COUNTS.map((n) => (
            <button
              key={n}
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

        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button className="py-3 text-base sm:flex-1" onClick={() => onChoose(count, false)}>
            Select {count === 1 ? '1 seat' : `${count} seats`}
          </Button>
          <Button
            variant="secondary"
            className="py-3 text-base sm:flex-1"
            onClick={() => onChoose(count, true)}
          >
            {count === 1 ? 'Find the best seat' : `Find the best ${count} seats together`}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
