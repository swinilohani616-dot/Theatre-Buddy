import { AnimatePresence, motion } from 'framer-motion';

export interface Point {
  x: number;
  y: number;
}

/**
 * The demo cursor: glides between points (in px, relative to the intro), and shows a soft
 * gold ripple on each click. Purely visual.
 */
export function FakeCursor({
  at,
  from,
  visible,
  clickKey,
  glideMs,
}: {
  /** Where the cursor's tip should be; null keeps it at `from`. */
  at: Point | null;
  /** Where it enters from (off the card, lower right). */
  from: Point;
  visible: boolean;
  /** Changes on every click: plays the press and the ripple. */
  clickKey: number;
  glideMs: number;
}) {
  const target = at ?? from;
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-30"
          initial={{ x: from.x, y: from.y, opacity: 0 }}
          animate={{ x: target.x, y: target.y, opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
          transition={{
            x: { duration: glideMs / 1000, ease: [0.45, 0, 0.2, 1] },
            y: { duration: glideMs / 1000, ease: [0.45, 0, 0.2, 1] },
            opacity: { duration: 0.3 },
          }}
        >
          {clickKey > 0 && (
            <motion.span
              key={clickKey}
              className="absolute -top-4 -left-4 size-8 rounded-full border border-gold-soft/80 bg-gold/20"
              initial={{ scale: 0.3, opacity: 0.9 }}
              animate={{ scale: 1.6, opacity: 0 }}
              transition={{ duration: 0.55, ease: 'easeOut' }}
            />
          )}
          <motion.svg
            key={`press-${clickKey}`}
            viewBox="0 0 24 24"
            className="size-6 drop-shadow-[0_4px_10px_rgb(0_0_0/0.6)]"
            initial={{ scale: clickKey > 0 ? 0.82 : 1 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
            style={{ originX: 0.1, originY: 0.1 }}
          >
            <path
              d="M3 2.5 20 11l-7.4 1.9L9.2 20z"
              fill="#f5f2ea"
              stroke="#0b0a09"
              strokeWidth={1.4}
              strokeLinejoin="round"
            />
          </motion.svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
