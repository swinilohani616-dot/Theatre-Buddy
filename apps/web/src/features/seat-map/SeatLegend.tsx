import { formatMoney, type ShowDetail } from '@theatre-buddy/contracts';
import { SEAT_PATH } from '../../design-system/SeatGlyph';
import { WheelchairMark } from '../../design-system/WheelchairIcon';
import { stageOutline } from './stage-colours';

function Swatch({
  fill,
  stroke,
  mark,
}: {
  fill: string;
  stroke: string;
  mark?: 'check' | 'cross' | 'clock';
}) {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
      <path d={SEAT_PATH} fill={fill} stroke={stroke} strokeWidth={1.8} />
      {mark === 'check' && (
        <path
          d="M8.5 15.5l2.6 2.6 4.6-5.2"
          fill="none"
          stroke="var(--color-white)"
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      )}
      {mark === 'clock' && (
        <>
          <circle
            cx="12"
            cy="15.5"
            r="4.6"
            fill="none"
            stroke="var(--color-white)"
            strokeWidth={1.6}
          />
          <path
            d="M12 13.2v2.5l1.7 1"
            fill="none"
            stroke="var(--color-white)"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </>
      )}
      {mark === 'cross' && (
        <path
          d="M9 13l6 6M15 13l-6 6"
          stroke="var(--color-bone-muted)"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/**
 * The legend on the stage: categories with prices, then seat states, each drawn the way the
 * map draws them (shape and mark as well as colour).
 */
export function SeatLegend({ prices }: { prices: ShowDetail['prices'] }) {
  return (
    <div className="flex flex-col gap-4 border-t border-stage-line pt-4 font-ui text-sm text-bone md:flex-row md:items-start md:gap-8">
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <pattern
            id="legend-hatch"
            patternUnits="userSpaceOnUse"
            width="4"
            height="4"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="4" stroke="var(--color-bone-muted)" strokeWidth="1.6" />
          </pattern>
        </defs>
      </svg>
      <ul aria-label="Seat categories" className="flex flex-wrap gap-x-6 gap-y-2 md:shrink-0">
        {prices.map((category) => (
          <li key={category.id} className="flex items-center gap-2">
            <Swatch fill="transparent" stroke={stageOutline(category.colorHex)} />
            <span>
              {category.name}{' '}
              <span className="tabular text-gold-soft">{formatMoney(category.price)}</span>
            </span>
          </li>
        ))}
      </ul>
      <ul
        aria-label="Seat states"
        className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-bone-muted md:border-l md:border-stage-line md:pl-8"
      >
        <li className="flex items-center gap-2">
          <Swatch fill="transparent" stroke="var(--color-bone)" />
          Available
        </li>
        <li className="flex items-center gap-2">
          <Swatch fill="var(--color-seat-blue)" stroke="var(--color-seat-blue)" mark="check" />
          Your selection
        </li>
        <li className="flex items-center gap-2">
          <Swatch fill="var(--color-seat-blue)" stroke="var(--color-seat-blue)" mark="clock" />
          Reserved for you
        </li>
        <li className="flex items-center gap-2">
          <Swatch fill="url(#legend-hatch)" stroke="var(--color-bone-muted)" />
          Someone is booking
        </li>
        <li className="flex items-center gap-2">
          <Swatch fill="var(--color-stage-line)" stroke="var(--color-stage-line)" />
          Booked
        </li>
        <li className="flex items-center gap-2">
          <Swatch fill="var(--color-stage-line)" stroke="var(--color-stage-line)" mark="cross" />
          Not for sale
        </li>
        <li className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
            <WheelchairMark color="var(--color-bone)" />
          </svg>
          Wheelchair space
        </li>
      </ul>
    </div>
  );
}
