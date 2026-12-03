import { SeatGlyph } from '../../design-system/SeatGlyph';

/**
 * Decorative hero illustration: a glowing screen above curved rows of seats, drawn
 * with the same seat glyph and category colours as the real seat map. Purely visual
 * (aria-hidden); generated deterministically so it renders identically every time.
 */

const WIDTH = 640;
const HEIGHT = 320;
const SCREEN_Y = 44;
const CENTER_X = WIDTH / 2;
// Rows are arcs around a point far above the screen, so they bend toward it like real cinema rows.
const CURVE_CENTER_Y = -520;
const FIRST_ROW_RADIUS = 640;
const ROW_PITCH = 30;
const SEAT_SIZE = 18;
const SEAT_PITCH = 22;

type Category = 'regular' | 'premium' | 'recliner';
interface Row {
  seats: number;
  category: Category;
}

const ROWS: Row[] = [
  { seats: 16, category: 'regular' },
  { seats: 18, category: 'regular' },
  { seats: 18, category: 'regular' },
  { seats: 20, category: 'premium' },
  { seats: 20, category: 'premium' },
  { seats: 14, category: 'recliner' },
];

const CATEGORY_CLASS: Record<Category, string> = {
  regular: 'fill-transparent stroke-projector-muted',
  premium: 'fill-transparent stroke-velvet',
  recliner: 'fill-transparent stroke-lagoon',
};

/** Seats already "booked" in the picture: a fixed, natural-looking pattern. */
function isBooked(row: number, seat: number): boolean {
  return (row * 7 + seat * 3) % 5 === 0;
}

const MY_ROW = 3;

interface PlacedSeat {
  key: string;
  x: number;
  y: number;
  rotation: number;
  className: string;
}

function layoutSeats(): PlacedSeat[] {
  const placed: PlacedSeat[] = [];
  ROWS.forEach((row, rowIndex) => {
    const radius = FIRST_ROW_RADIUS + rowIndex * ROW_PITCH;
    // Two aisles split each row into blocks of 4 | middle | 4 (one seat-width gap each).
    const aisleGap = SEAT_PITCH;
    const totalWidth = row.seats * SEAT_PITCH + 2 * aisleGap;
    const middleStart = Math.floor(row.seats / 2) - 1; // my two seats sit in the centre
    for (let seat = 0; seat < row.seats; seat++) {
      const gaps = (seat >= 4 ? 1 : 0) + (seat >= row.seats - 4 ? 1 : 0);
      const arcPosition = -totalWidth / 2 + seat * SEAT_PITCH + gaps * aisleGap + SEAT_PITCH / 2;
      const angle = arcPosition / radius;
      const mine = rowIndex === MY_ROW && (seat === middleStart || seat === middleStart + 1);
      placed.push({
        key: `${rowIndex}-${seat}`,
        x: CENTER_X + radius * Math.sin(angle),
        y: CURVE_CENTER_Y + radius * Math.cos(angle),
        rotation: (-angle * 180) / Math.PI,
        className: mine
          ? 'fill-aisle stroke-aisle'
          : isBooked(rowIndex, seat)
            ? 'fill-house-800 stroke-house-800'
            : CATEGORY_CLASS[row.category],
      });
    }
  });
  return placed;
}

const SEATS = layoutSeats();

export function AuditoriumIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {/* Brightest at the screen, fading to nothing at the ellipse edge (r = 50% of its box). */}
        <radialGradient id="screen-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-projector)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--color-projector)" stopOpacity="0" />
        </radialGradient>
        {/* Light only falls forward from the screen, never above it. */}
        <clipPath id="below-screen">
          <rect x="0" y={SCREEN_Y - 8} width={WIDTH} height={HEIGHT} />
        </clipPath>
      </defs>
      {/* Light from the screen falling over the first rows. */}
      <ellipse
        cx={CENTER_X}
        cy={SCREEN_Y}
        rx="250"
        ry="230"
        fill="url(#screen-glow)"
        clipPath="url(#below-screen)"
      />
      {/* The screen: a gently curved band. */}
      <path
        d={`M${CENTER_X - 210} ${SCREEN_Y} Q ${CENTER_X} ${SCREEN_Y - 18} ${CENTER_X + 210} ${SCREEN_Y}`}
        className="fill-none stroke-projector"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <g strokeWidth="1.6">
        {SEATS.map((s) => (
          <SeatGlyph
            key={s.key}
            x={s.x}
            y={s.y}
            size={SEAT_SIZE}
            rotation={s.rotation}
            className={s.className}
          />
        ))}
      </g>
    </svg>
  );
}
