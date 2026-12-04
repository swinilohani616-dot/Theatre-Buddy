import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

const chipBase =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-sm border px-4 ' +
  'font-ui text-sm whitespace-nowrap transition-colors duration-200 ease-out sm:min-h-9 ' +
  'disabled:cursor-not-allowed disabled:opacity-45';

const chipOff = 'border-line text-ink-muted hover:border-gold hover:text-gold-soft';
const chipOn = 'border-gold bg-gold/10 font-medium text-gold-soft';

/** Classes for a chip-shaped control, for links or custom buttons that must match `Chip`. */
export function chipClasses(selected = false, extra = ''): string {
  return `${chipBase} ${selected ? chipOn : chipOff} ${extra}`.trim();
}

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected: boolean;
}

/**
 * Toggle chip for filters (languages, formats, amenities): a pill outline in `line`, ink when
 * selected. `aria-pressed` tells screen readers whether it is on.
 */
export function Chip({ selected, className = '', ...props }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={chipClasses(selected, className)}
      {...props}
    />
  );
}

/** A chip that navigates (e.g. "IMAX" on the home page opening the filtered cinema list). */
export function ChipLink({ className = '', ...props }: LinkProps) {
  return <Link className={chipClasses(false, className)} {...props} />;
}

/**
 * A static label in chip shape: formats, languages, certificates. Not interactive.
 * `tone="stage"` is the version for the black stage box.
 */
export function Tag({
  children,
  tone = 'paper',
  className = '',
}: {
  children: ReactNode;
  tone?: 'paper' | 'stage';
  className?: string;
}) {
  const tones = {
    paper: 'border-line text-ink-muted',
    stage: 'border-stage-line text-bone-muted',
  };
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-2 py-0.5 font-ui text-xs font-medium whitespace-nowrap ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
