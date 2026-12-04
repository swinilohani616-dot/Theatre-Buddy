/**
 * The Theatre Buddy wordmark: a small gold screen arc over the name, set in Crimson Pro.
 * Inherits colour for the name, so it works on any surface; the arc is always gold.
 */
export function Wordmark({
  size = 'md',
  className = '',
}: {
  /** `md` for the top bar, `sm` for the footer and other quiet places. */
  size?: 'sm' | 'md';
  className?: string;
}) {
  const sizes = { sm: 'text-lg', md: 'text-xl sm:text-2xl' };
  return (
    <span
      className={`inline-flex items-center gap-2.5 leading-none whitespace-nowrap ${sizes[size]} ${className}`}
    >
      <svg viewBox="0 0 28 16" className="h-[0.7em] w-auto shrink-0" aria-hidden="true">
        <path
          d="M2 13.5Q14 1 26 13.5"
          fill="none"
          stroke="var(--color-gold)"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        <circle cx="14" cy="13.5" r="1.6" fill="var(--color-gold-soft)" />
      </svg>
      <span className="font-wordmark">Theatre Buddy</span>
    </span>
  );
}
