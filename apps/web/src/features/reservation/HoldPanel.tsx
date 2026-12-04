import { formatMoney, type Money } from '@theatre-buddy/contracts';
import { Button, ButtonLink } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { formatTime } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { formatCountdown, remainingMs, type TimedHold } from './countdown';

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
 * The reserved state in the seat page's bottom bar (docs/11 §9): "Seats reserved until 8:12 pm" with a countdown on the
 * server's clock, "Continue to payment", the one-time extension and "Change seats". A hold in
 * CHECKOUT already has a booking awaiting payment, so the panel points to it instead.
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

  if (hold.status === 'CHECKOUT') {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-2xl font-light">Your booking awaits payment</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            {seatSummary}. Pay by {until} to keep these seats.
          </p>
        </div>
        <ButtonLink to="/bookings" className="py-3 text-base">
          Go to My bookings
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-display text-2xl font-light">Seats reserved until {until}</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            <span
              role="timer"
              aria-live="off"
              aria-label={`${formatCountdown(left)} left`}
              className={`font-mono font-semibold ${expiringSoon ? 'text-danger' : 'text-ink'}`}
            >
              {formatCountdown(left)}
            </span>{' '}
            left to complete your booking.
          </p>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm">
            <span className="font-semibold">{seatSummary}</span>
            {total && <span className="tabular">{formatMoney(total)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {hold.extensionsRemaining > 0 && (
            <Button variant="secondary" onClick={onExtend} disabled={extending}>
              {extending ? 'Adding time…' : 'Keep them 2 more minutes'}
            </Button>
          )}
          <Button variant="ghost" onClick={onChangeSeats} disabled={releasing}>
            {releasing ? 'Releasing…' : 'Change seats'}
          </Button>
          <ButtonLink
            to={`/checkout/${hold.holdId}`}
            className="order-first w-full py-3 text-base sm:order-none sm:w-auto"
          >
            Continue to payment
          </ButtonLink>
        </div>
      </div>
      {expiringSoon && (
        <p role="status" className="text-sm text-danger">
          Less than a minute left. Your seats will be released when the timer ends.
        </p>
      )}
      {(extendError || releaseError) && (
        <InlineAlert tone="danger" title={(extendError ?? releaseError)!} />
      )}
    </div>
  );
}
