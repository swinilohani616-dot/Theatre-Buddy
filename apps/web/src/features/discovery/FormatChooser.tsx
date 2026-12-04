import type { ShowFormat } from '@theatre-buddy/contracts';
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router';

const FORMAT_HINTS: Record<ShowFormat, string> = {
  '2D': 'Standard screen',
  '3D': 'With 3D glasses',
  IMAX: 'Giant screen, bigger sound',
  '4DX': 'Moving seats and effects',
};

/**
 * "Which format?" chooser, shown before the show times when a film plays in more than one
 * format. A modal dialog (a bottom sheet on small screens): focus moves into it, Tab stays
 * inside, Escape or the backdrop closes it, and focus returns to the button that opened it.
 */
export function FormatChooser({
  open,
  title,
  language,
  formats,
  hrefFor,
  onClose,
}: {
  open: boolean;
  title: string;
  language: string;
  formats: ShowFormat[];
  hrefFor: (format: ShowFormat | undefined) => string;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    return () => opener?.focus();
  }, [open]);

  if (!open) return null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>('a, button')];
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-night/75 backdrop-blur-sm motion-safe:animate-[fade-in_260ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={onKeyDown}
        className="relative w-full max-w-md rounded-t-[var(--radius-sheet)] border border-line bg-paper p-7 motion-safe:animate-[sheet-in_320ms_var(--ease-lumina)] sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={headingId} className="font-display text-3xl font-light">
              Choose a format
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {title}, {language}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 flex size-11 items-center justify-center rounded-md text-ink-muted hover:bg-sunk hover:text-ink"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.75" />
            </svg>
          </button>
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-2">
          {formats.map((format) => (
            <li key={format}>
              <Link
                to={hrefFor(format)}
                className="group flex min-h-16 flex-col justify-center rounded-md border border-line px-4 py-3 transition-colors duration-200 hover:border-gold hover:bg-gold/5"
              >
                <span className="font-ui text-lg font-medium group-hover:text-gold-soft">
                  {format}
                </span>
                <span className="text-xs text-ink-muted">{FORMAT_HINTS[format]}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link
          to={hrefFor(undefined)}
          className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4 text-gold decoration-gold/40 hover:text-gold-soft"
        >
          See every format
        </Link>
      </div>
    </div>
  );
}
