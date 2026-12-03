/** The Theatre Buddy name set in the marquee display face. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display text-xl font-extrabold tracking-[0.01em] ${className}`}>
      Theatre Buddy
    </span>
  );
}
