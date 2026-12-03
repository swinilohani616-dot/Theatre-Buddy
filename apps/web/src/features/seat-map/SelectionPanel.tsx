import { formatMoney, MAX_SEATS_PER_BOOKING } from '@theatre-buddy/contracts';
import type { ReactNode } from 'react';
import { Button } from '../../design-system/Button';
import type { MapSeat } from './model';
import { groupLabel, type SelectionSummary } from './selection';

/** Details of the seat under the pointer or keyboard focus, including its view quality. */
export function SeatInfo({ seat }: { seat: MapSeat | null }) {
  if (!seat) {
    return (
      <p className="text-sm text-ink-muted">
        Point at or move to a seat to see its view score and distance.
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-ink-muted">Seat</dt>
      <dd>
        Row {seat.rowLabel}, seat {seat.number}
      </dd>
      <dt className="text-ink-muted">Category</dt>
      <dd>
        {seat.categoryName}
        {seat.price && seat.state === 'A' ? (
          <span className="tabular">, {formatMoney(seat.price)}</span>
        ) : null}
      </dd>
      <dt className="text-ink-muted">View score</dt>
      <dd className="tabular">{seat.viewScore} / 100</dd>
      <dt className="text-ink-muted">To the screen</dt>
      <dd className="tabular">{seat.distanceM.toFixed(1)} m</dd>
    </dl>
  );
}

/** "3 seats", "1 seat". */
export const seatsText = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`;

/** What is selected, whether the seats are together, and the total. */
export function SelectionPanel({
  summary,
  target = null,
  onClear,
  action,
}: {
  summary: SelectionSummary;
  /** How many seats the customer said they want ("How many seats?"), if they said. */
  target?: number | null;
  onClear: () => void;
  /** An extra step for the selection, shown under the summary. */
  action?: ReactNode;
}) {
  if (summary.seats.length === 0) {
    return (
      <div>
        <p className="font-semibold">No seats selected yet</p>
        <p className="mt-1 text-sm text-ink-muted">
          {target
            ? `Pick ${seatsText(target)} on the map. Prices are per seat.`
            : `Select up to ${MAX_SEATS_PER_BOOKING} seats on the map. Prices are per seat.`}
        </p>
      </div>
    );
  }
  const missing = target ? target - summary.seats.length : 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-semibold">
          {seatsText(summary.seats.length)}: {summary.groups.map(groupLabel).join(', ')}
        </p>
        {summary.total && (
          <p className="tabular text-lg font-semibold">{formatMoney(summary.total)}</p>
        )}
      </div>
      {summary.seats.length > 1 && (
        <p className={`text-sm ${summary.together ? 'text-success' : 'text-ink-muted'}`}>
          {summary.together
            ? 'Your seats are together.'
            : `Your seats are in ${summary.groups.length} separate groups.`}
        </p>
      )}
      {missing > 0 && (
        <p className="text-sm text-ink-muted">
          Pick {missing} more {missing === 1 ? 'seat' : 'seats'} to seat your group of {target}.
        </p>
      )}
      <ul className="text-sm text-ink-muted">
        {summary.byCategory.map((line) => (
          <li key={line.name} className="tabular">
            {line.count} × {line.name}, {formatMoney(line.price)} each
          </li>
        ))}
      </ul>
      {action}
      <Button variant="secondary" onClick={onClear} className="self-start">
        Clear selection
      </Button>
    </div>
  );
}
