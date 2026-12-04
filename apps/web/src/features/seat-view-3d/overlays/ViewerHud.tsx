import { formatMoney } from '@theatre-buddy/contracts';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { MapSeat } from '../../seat-map/model';
import { SEAT_3D } from '../scene/palette';
import { GLASS } from '../ViewerToolbar';

const EASE = [0.22, 1, 0.36, 1] as const;

function seatStatus(
  seat: MapSeat,
  selected: boolean,
): { text: string; tone: 'blue' | 'muted' | 'bone' } {
  if (selected) return { text: 'Selected', tone: 'blue' };
  if (seat.state === 'M') return { text: 'Reserved', tone: 'blue' };
  if (seat.state === 'A') return { text: 'Available', tone: 'bone' };
  if (seat.state === 'H') return { text: 'On hold', tone: 'muted' };
  return { text: 'Booked', tone: 'muted' };
}

/**
 * The compact indicator of the seat being viewed, top left over the 3D view: row and seat,
 * category, price and whether it is yours. Changing seat slides the new one in.
 */
export function SeatBadge({ seat, selected }: { seat: MapSeat; selected: boolean }) {
  const status = seatStatus(seat, selected);
  return (
    <div className={`pointer-events-auto overflow-hidden rounded-2xl ${GLASS}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={seat.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.28, ease: EASE }}
          className="flex items-center gap-3 py-2 pr-3.5 pl-2"
        >
          <span
            aria-hidden="true"
            className={`grid size-10 place-items-center rounded-xl font-display text-lg leading-none ${
              status.tone === 'blue'
                ? 'bg-seat-blue text-white shadow-[0_0_18px_-2px_rgba(76,125,255,0.75)]'
                : 'bg-white/8 text-bone'
            }`}
          >
            {seat.label}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-[11px] font-semibold tracking-[0.14em] text-bone-muted uppercase">
              Row {seat.rowLabel} · Seat {seat.number}
            </span>
            <span className="flex items-center gap-2 text-sm text-bone">
              <span className="truncate">{seat.categoryName}</span>
              {seat.price && seat.state === 'A' && !selected ? (
                <span className="font-mono text-bone-muted">{formatMoney(seat.price)}</span>
              ) : null}
              <span
                className={`rounded-full px-1.5 py-px text-[11px] font-semibold ${
                  status.tone === 'blue'
                    ? 'bg-seat-blue/20 text-[#9db8ff]'
                    : status.tone === 'muted'
                      ? 'bg-white/8 text-bone-muted'
                      : 'bg-white/10 text-bone'
                }`}
              >
                {status.text}
              </span>
            </span>
          </span>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** What the seat colours mean in 3D (they differ from the 2D map's category colours). */
export function Legend3D() {
  const items = [
    { label: 'Available', colour: SEAT_3D.available, ring: true },
    { label: 'Booked', colour: SEAT_3D.booked, ring: false },
    { label: 'Yours', colour: SEAT_3D.selected, ring: false },
  ];
  return (
    <ul
      aria-label="Seat colours in 3D"
      className={`pointer-events-auto flex items-center gap-3 rounded-full px-3 py-1.5 text-[11px] text-bone-muted ${GLASS}`}
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`size-2.5 rounded-[3px] ${item.ring ? 'ring-1 ring-white/25' : ''}`}
            style={{ background: item.colour }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * The seats you have selected, as chips: the 3D view always shows the same selection as
 * the 2D map, and a chip flies the camera to that seat.
 */
export function YourSeats({
  seats,
  viewingId,
  onView,
}: {
  seats: MapSeat[];
  viewingId: string;
  onView: (seat: MapSeat) => void;
}) {
  return (
    <AnimatePresence initial={false}>
      {seats.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25, ease: EASE }}
          className={`pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl py-1.5 pr-1.5 pl-3 ${GLASS}`}
        >
          <span className="text-[11px] font-semibold tracking-[0.14em] whitespace-nowrap text-bone-muted uppercase">
            Your seats
          </span>
          {seats.map((seat) => (
            <motion.button
              layout
              key={seat.id}
              type="button"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              onClick={() => onView(seat)}
              aria-label={`Show the view from your seat ${seat.label}`}
              aria-current={seat.id === viewingId ? 'true' : undefined}
              className={`h-7 shrink-0 rounded-lg px-2 font-mono text-xs font-semibold transition-colors ${
                seat.id === viewingId
                  ? 'bg-seat-blue text-white'
                  : 'bg-seat-blue/15 text-[#9db8ff] hover:bg-seat-blue/30'
              }`}
            >
              {seat.label}
            </motion.button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** How to move the camera: shown for a few seconds after each mode change, then fades. */
export function ControlsHint({ text }: { text: string }) {
  const [visible, setVisible] = useState(true);
  const [shown, setShown] = useState(text);
  if (shown !== text) {
    setShown(text);
    setVisible(true);
  }
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 5000);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <AnimatePresence>
      {visible && (
        <motion.p
          key={text}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: EASE }}
          className={`rounded-full px-3 py-1 text-center text-xs text-bone/80 ${GLASS}`}
        >
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}
