import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { IconButton } from './Button';
import { Icon } from './Icon';

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

interface RailProps {
  /** Accessible name of the list, e.g. "Movies now showing". */
  label: string;
  /** `<li>` items; give each a fixed width (e.g. `w-40 sm:w-48`). */
  children: ReactNode;
  /** Where the arrow buttons sit vertically (e.g. the middle of a poster, not of the card). */
  arrowTop?: string;
  className?: string;
}

/**
 * A horizontal row that scrolls: swipe on touch screens (with snap points), previous / next
 * buttons from 768 px up. Items stay in the normal tab order, so keyboard users can also Tab
 * through them and the browser scrolls each into view.
 */
export function Rail({ label, children, arrowTop = '50%', className = '' }: RailProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [edges, setEdges] = useState({ atStart: true, atEnd: true });

  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const atStart = list.scrollLeft <= 2;
    const atEnd = list.scrollLeft + list.clientWidth >= list.scrollWidth - 2;
    setEdges((prev) =>
      prev.atStart === atStart && prev.atEnd === atEnd ? prev : { atStart, atEnd },
    );
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    measure();
    list.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(list);
    return () => {
      list.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [measure, children]);

  function page(direction: 1 | -1) {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({
      left: direction * list.clientWidth * 0.85,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  return (
    <div className={`relative ${className}`}>
      <ul
        ref={listRef}
        id={listId}
        aria-label={label}
        className="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6 md:mx-0 md:scroll-px-0 md:px-0"
      >
        {children}
      </ul>
      {!(edges.atStart && edges.atEnd) && (
        <div className="hidden md:block">
          <IconButton
            label="Scroll back"
            aria-controls={listId}
            disabled={edges.atStart}
            onClick={() => page(-1)}
            style={{ top: arrowTop }}
            className="absolute -left-5 -translate-y-1/2 disabled:invisible"
          >
            <Icon name="chevron-left" />
          </IconButton>
          <IconButton
            label="Scroll forward"
            aria-controls={listId}
            disabled={edges.atEnd}
            onClick={() => page(1)}
            style={{ top: arrowTop }}
            className="absolute -right-5 -translate-y-1/2 disabled:invisible"
          >
            <Icon name="chevron-right" />
          </IconButton>
        </div>
      )}
    </div>
  );
}
