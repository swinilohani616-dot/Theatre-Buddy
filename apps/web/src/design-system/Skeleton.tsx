interface SkeletonProps {
  className?: string;
}

/** Loading placeholder. A gentle pulse; reduced-motion users get a static block. */
export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-sm bg-house-800 motion-reduce:animate-none ${className}`}
    />
  );
}
