import type { ButtonHTMLAttributes } from 'react';

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected: boolean;
}

/** Toggle chip for filters. `aria-pressed` tells screen readers whether it is on. */
export function Chip({ selected, className = '', ...props }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`rounded-sm border px-3 py-1.5 text-sm transition-colors duration-[120ms] ${
        selected
          ? 'border-aisle bg-aisle text-house-950'
          : 'border-house-600 text-projector-muted hover:border-projector-muted hover:text-projector'
      } ${className}`}
      {...props}
    />
  );
}
