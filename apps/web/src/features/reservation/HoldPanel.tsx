import { formatMoney, type Money } from '@theatre-buddy/contracts';
import { useEffect, useState } from 'react';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { formatTime } from '../../lib/format';
import { formatCountdown, remainingMs, type TimedHold } from './countdown';

/** Re-renders every second while mounted. */
function useNow(intervalMs = 1_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

interface HoldPanelProps {
  timedHold: TimedHold;
  timeZone: string;
  seatSummary: string;
  total: Money | null;
  expiringSoon: boolean;
  onExtend: () => void;
  extending: boolean;
  extendError: string | null;
  onChangeSeats: () => void;
  releasing: boolean;
  releaseError: string | null;
}

/**
 * The reserved state (docs/11 §9): "Seats reserved until 8:12 pm" with a countdown on the
 * server's clock, the one-time extension and "Change seats". Payment arrives in Phase 7, so
 * the panel says so instead of showing a button that cannot work yet.
 */
export function HoldPanel({
  timedHold,
  timeZone,
  seatSummary,
  total,
  expiringSoon,
  onExtend,
  extending,
  extendError,
  onChangeSeats,
  releasing,
  releaseError,
}: HoldPanelProps) {
  const now = useNow();
  const left = remainingMs(timedHold, now);
  const { hold } = timedHold;
  // The clock time on the server, shown in the theatre's time zone.
  const until = formatTime(hold.expiresAt, timeZone);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-display text-xl font-bold text-aisle">Seats reserved until {until}</p>
        <p className="mt-1 text-sm text-projector-muted">
          <span
            role="timer"
            aria-live="off"
            aria-label={`${formatCountdown(left)} left`}
            className={`tabular font-semibold ${expiringSoon ? 'text-danger' : 'text-projector'}`}
          >
            {formatCountdown(left)}
          </span>{' '}
          left to complete your booking.
        </p>
      </div>
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-semibold">{seatSummary}</p>
        {total && <p className="tabular text-lg font-semibold">{formatMoney(total)}</p>}
      </div>
      {expiringSoon && (
        <p role="status" className="text-sm text-danger">
          Less than a minute left. Your seats will be released when the timer ends.
        </p>
      )}
      <p className="text-sm text-projector-muted">
        Payment opens in the next release. Your seats stay reserved until the timer runs out.
      </p>
      {(extendError || releaseError) && (
        <InlineAlert tone="danger" title={(extendError ?? releaseError)!} />
      )}
      <div className="flex flex-wrap gap-3">
        {hold.extensionsRemaining > 0 && (
          <Button variant="secondary" onClick={onExtend} disabled={extending}>
            {extending ? 'Adding time…' : 'Keep them 2 more minutes'}
          </Button>
        )}
        <Button variant="ghost" onClick={onChangeSeats} disabled={releasing}>
          {releasing ? 'Releasing…' : 'Change seats'}
        </Button>
      </div>
    </div>
  );
}
