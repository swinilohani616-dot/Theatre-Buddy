/**
 * "Theatre Buddy" set in Archivo at its expanded width (125 %) and heaviest weight: the only
 * place the expanded width is used. Inherits colour, so it works on the ink top bar and on bone.
 */
export function Wordmark({
  size = 'md',
  className = '',
}: {
  /** `md` for the top bar, `sm` for the footer and other quiet places. */
  size?: 'sm' | 'md';
  className?: string;
}) {
  const sizes = { sm: 'text-base', md: 'text-lg sm:text-xl' };
  return (
    <span className={`font-wordmark leading-none whitespace-nowrap ${sizes[size]} ${className}`}>
      Theatre Buddy
    </span>
  );
}
