import { motion, type Transition } from 'framer-motion';
import { INTRO_PICK, INTRO_SEAT_PRICE, INTRO_SHOW, INTRO_TIMING as T } from './intro-config';
import { introLayout, pickedSeatIds } from './intro-hall';
import { atLeast, type Phase } from './intro-phase';

const EASE = [0.22, 1, 0.36, 1] as const;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Elements the demo cursor aims at: the two picked seats and the Preview button. */
export type CardTarget = 'seat0' | 'seat1' | 'preview';

/** Rows of the intro hall for the card: two blocks per row, numbers left to right. */
function cardRows() {
  const layout = introLayout();
  return layout.rows.map((row) => {
    const seats = layout.seats.filter((s) => s.rowId === row.id);
    return {
      label: row.label,
      blocks: [0, 1].map((segment) =>
        seats.filter((s) => s.segment === segment).sort((a, b) => a.number - b.number),
      ),
    };
  });
}
const ROWS = cardRows();

function Seat({
  id,
  number,
  taken,
  phase,
  targetRef,
}: {
  id: string;
  number: number;
  taken: boolean;
  phase: Phase;
  targetRef?: (el: HTMLElement | null) => void;
}) {
  const picked = pickedSeatIds.includes(id);
  const lifted = picked && atLeast(phase, 'hover') && !atLeast(phase, 'selected');
  const filled = picked && atLeast(phase, 'selected');
  const spring: Transition = { type: 'spring', stiffness: 520, damping: 22 };
  return (
    <motion.span
      ref={targetRef}
      className="relative flex size-[var(--seat)] items-start justify-center"
      animate={{ scale: lifted ? 1.08 : filled ? [1, 1.16, 1] : 1, y: lifted ? -1.5 : 0 }}
      transition={filled ? { duration: 0.42, ease: EASE } : spring}
    >
      <span
        className={`flex h-[78%] w-full items-center justify-center rounded-[28%] border font-ui text-[0.5625rem] leading-none font-semibold transition-[background-color,border-color,box-shadow,color] duration-300 ${
          filled
            ? 'border-gold-soft/70 bg-[linear-gradient(160deg,var(--color-gold-soft),var(--color-gold)_55%,var(--color-gold-deep))] text-night shadow-[0_0_14px_rgb(197_160_89/0.55)]'
            : taken
              ? 'border-transparent bg-[#2a2724] text-transparent'
              : lifted
                ? 'border-gold-soft/80 text-transparent shadow-[0_0_10px_rgb(232_208_163/0.35)]'
                : 'border-white/30 text-transparent'
        }`}
      >
        {filled ? number : null}
      </span>
      {/* The seat base. */}
      <span
        className={`absolute bottom-0 h-[12%] w-[64%] rounded-full ${
          filled ? 'bg-gold' : taken ? 'bg-[#2a2724]' : 'bg-white/25'
        }`}
      />
    </motion.span>
  );
}

/**
 * Step 1–3 of the intro: "Tonight's show" as a glassy booking card. The screen arc draws in,
 * the rows stagger in, the cursor's pick fills gold and the footer prices it. Decorative for
 * assistive technology (the intro's heading and button carry the meaning).
 */
export function SeatMapCard({
  phase,
  taken,
  onTarget,
  gridHidden,
}: {
  phase: Phase;
  taken: ReadonlySet<string>;
  onTarget: (target: CardTarget, element: HTMLElement | null) => void;
  /** The grid has cross-faded into the 3D view: the card keeps only its header and footer. */
  gridHidden: boolean;
}) {
  const selected = atLeast(phase, 'selected');
  const pressing = phase === 'press';
  const count = INTRO_PICK.seats.length;
  const seatsText = `${INTRO_PICK.seats[0]}–${INTRO_PICK.seats[INTRO_PICK.seats.length - 1]}`;

  return (
    <motion.div
      aria-hidden="true"
      data-intro-card
      initial={{ opacity: 0, y: 16, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, transition: { duration: T.cardOut / 1000 } }}
      transition={{ duration: 0.6, ease: EASE }}
      className="relative w-full max-w-[420px] [--seat:clamp(16px,5.1vw,22px)]"
    >
      {/* The glass behind the grid fades with it, so the 3D flight shows through. */}
      <motion.div
        className="absolute inset-0 rounded-[20px] border border-white/8 bg-[#141210]/92 shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)] backdrop-blur-xl"
        animate={{ opacity: gridHidden ? 0 : 1 }}
        transition={{ duration: T.crossfadeDuration / 1000 }}
      />

      <div className="relative flex flex-col">
        {/* Header. */}
        <div
          className={`flex items-center justify-between gap-3 px-5 pt-5 pb-4 transition-[background-color,border-color] duration-300 ${
            gridHidden
              ? 'rounded-[20px] border border-white/8 bg-[#141210]/80 backdrop-blur-xl'
              : ''
          }`}
        >
          <div className="min-w-0">
            <p className="font-ui text-sm font-medium text-ink">{INTRO_SHOW.label}</p>
            <p className="font-sans text-xs text-ink-muted">{INTRO_SHOW.meta}</p>
          </div>
          <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 font-ui text-xs text-ink">
            <span className="text-ink-muted">−</span>
            <span className="tabular whitespace-nowrap">{INTRO_SHOW.tickets} tickets</span>
            <span className="text-ink-muted">+</span>
          </div>
        </div>

        {/* Screen arc and seat grid. */}
        <motion.div
          animate={{ opacity: gridHidden ? 0 : 1 }}
          transition={{ duration: T.crossfadeDuration / 1000 }}
          className="px-4 pb-4"
        >
          <svg viewBox="0 0 300 40" className="mx-auto block w-[86%] overflow-visible">
            <defs>
              <linearGradient id="intro-screen" x1="0" x2="1">
                <stop offset="0" stopColor="var(--color-gold)" stopOpacity="0.2" />
                <stop offset="0.5" stopColor="var(--color-gold-soft)" />
                <stop offset="1" stopColor="var(--color-gold)" stopOpacity="0.2" />
              </linearGradient>
              <filter id="intro-screen-glow" x="-20%" y="-200%" width="140%" height="500%">
                <feGaussianBlur stdDeviation="4" />
              </filter>
            </defs>
            {[
              { filter: 'url(#intro-screen-glow)', width: 5, opacity: 0.7 },
              { filter: undefined, width: 1.6, opacity: 1 },
            ].map((stroke, i) => (
              <motion.path
                key={i}
                d="M8 30 Q150 2 292 30"
                fill="none"
                stroke="url(#intro-screen)"
                strokeWidth={stroke.width}
                strokeLinecap="round"
                filter={stroke.filter}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: stroke.opacity }}
                transition={{ duration: T.screenArcDraw / 1000, ease: 'easeInOut', delay: 0.1 }}
              />
            ))}
            <motion.text
              x="150"
              y="39"
              textAnchor="middle"
              className="fill-ink-muted font-ui text-[7px] tracking-[0.4em]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: T.screenArcDraw / 1000 }}
            >
              SCREEN
            </motion.text>
          </svg>

          <div className="mt-3 flex flex-col items-center gap-[calc(var(--seat)*0.32)]">
            {ROWS.map((row, i) => (
              <motion.div
                key={row.label}
                className="flex items-center gap-[calc(var(--seat)*0.45)]"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.4,
                  ease: EASE,
                  delay: (T.rowsStart + i * T.rowStagger) / 1000,
                }}
              >
                <span className="w-3 text-center font-ui text-[0.625rem] text-ink-faint">
                  {row.label}
                </span>
                {row.blocks.map((block, b) => (
                  <div
                    key={b}
                    className={`flex gap-[calc(var(--seat)*0.2)] ${b === 1 ? 'ml-[calc(var(--seat)*0.6)]' : ''}`}
                  >
                    {block.map((seat) => {
                      const pick = pickedSeatIds.indexOf(seat.id);
                      return (
                        <Seat
                          key={seat.id}
                          id={seat.id}
                          number={seat.number}
                          taken={taken.has(seat.id)}
                          phase={phase}
                          {...(pick >= 0 && {
                            targetRef: (el: HTMLElement | null) =>
                              onTarget(pick === 0 ? 'seat0' : 'seat1', el),
                          })}
                        />
                      );
                    })}
                  </div>
                ))}
                <span className="w-3 text-center font-ui text-[0.625rem] text-ink-faint">
                  {row.label}
                </span>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Footer: the selection and its price, Preview and Book. It leaves with the grid
            once Preview is pressed, so the picked seats and the flight are in view. */}
        <motion.div
          animate={{ opacity: gridHidden ? 0 : 1 }}
          transition={{ duration: T.crossfadeDuration / 1000 }}
          className="flex flex-col gap-3 border-t border-white/8 px-5 pt-4 pb-5"
        >
          <div className="flex items-baseline justify-between gap-3 font-ui text-sm">
            <span className={selected ? 'text-ink' : 'text-ink-muted'}>
              {selected ? `Row ${INTRO_PICK.row} · Seats ${seatsText}` : `Pick ${count} seats`}
            </span>
            <span className="tabular text-ink-muted">
              {count} × {rupees(INTRO_SEAT_PRICE)}
            </span>
          </div>
          <div className="flex gap-2.5">
            <motion.span
              ref={(el) => onTarget('preview', el)}
              animate={{ scale: pressing ? 0.97 : 1, opacity: selected ? 1 : 0.45 }}
              transition={{ type: 'spring', stiffness: 600, damping: 30 }}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-white/10 bg-[linear-gradient(180deg,#262320,#151311)] font-ui text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]"
            >
              <span className="text-gold-soft">⬡</span> Preview
            </motion.span>
            <motion.span
              animate={{ opacity: selected ? 1 : 0.45 }}
              className="flex min-h-11 flex-[1.4] items-center justify-center rounded-full bg-gold font-ui text-sm font-semibold whitespace-nowrap text-night"
            >
              Book seats · {rupees(INTRO_SEAT_PRICE * count)}
            </motion.span>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
}
