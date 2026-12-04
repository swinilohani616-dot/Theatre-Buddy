interface SkeletonProps {
  className?: string;
  /** `stage` for placeholders inside the black stage box. */
  tone?: 'paper' | 'stage';
}

/** Loading placeholder. A gentle pulse; reduced-motion users get a static block. */
export function Skeleton({ className = '', tone = 'paper' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md [animation-duration:2.2s] motion-reduce:animate-none ${
        tone === 'stage' ? 'bg-stage-raised' : 'bg-sunk'
      } ${className}`}
    />
  );
}
