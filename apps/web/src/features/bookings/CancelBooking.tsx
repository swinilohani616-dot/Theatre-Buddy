import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatMoney, type BookingDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { bookingKeys, cancelBooking } from '../../api/bookings';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { formatDateTime } from '../../lib/format';
import { errorText } from '../checkout/messages';
import { cancelKeyFor, clearCancelKey } from '../checkout/storage';

/**
 * "Cancel booking", following the server's cancellation policy (`booking.cancellation`): it
 * says what will be refunded and asks for confirmation first.
 */
export function CancelBooking({ booking }: { booking: BookingDetail }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const { cancellation } = booking;
  const cancel = useMutation({
    mutationFn: () => cancelBooking(booking.bookingId, cancelKeyFor(booking.bookingId)),
    onSuccess: async () => {
      clearCancelKey(booking.bookingId);
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: bookingKeys.detail(booking.bookingId) });
      await queryClient.invalidateQueries({ queryKey: bookingKeys.mine });
    },
  });

  if (!cancellation.allowed) {
    if (cancellation.blockedReason === 'WINDOW_CLOSED' && cancellation.deadline) {
      return (
        <p className="text-sm text-projector-muted">
          Cancellation closed at {formatDateTime(cancellation.deadline, booking.show.timezone)}.
        </p>
      );
    }
    return null;
  }

  const unpaid = booking.status === 'PENDING_PAYMENT';
  const consequence = unpaid
    ? 'Your seats will be released. Nothing has been charged.'
    : cancellation.refund
      ? `${formatMoney(cancellation.refund)} will be refunded to your original payment method.`
      : 'Your tickets will be cancelled.';

  if (!confirming) {
    return (
      <div className="flex flex-col gap-1">
        <Button variant="secondary" onClick={() => setConfirming(true)} className="self-start">
          {unpaid ? 'Release seats' : 'Cancel booking'}
        </Button>
        {!unpaid && cancellation.deadline && (
          <p className="text-xs text-projector-muted">
            Free cancellation until {formatDateTime(cancellation.deadline, booking.show.timezone)}.
          </p>
        )}
      </div>
    );
  }

  const question = unpaid ? 'Release these seats?' : 'Cancel this booking?';
  return (
    <div role="alertdialog" aria-label={question} aria-describedby="cancel-body">
      <InlineAlert
        tone="danger"
        title={question}
        action={
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => cancel.mutate()} disabled={cancel.isPending}>
              {cancel.isPending ? 'Cancelling…' : unpaid ? 'Yes, release seats' : 'Yes, cancel'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setConfirming(false)}
              disabled={cancel.isPending}
            >
              Keep booking
            </Button>
          </div>
        }
      >
        <span id="cancel-body">{consequence}</span>
        {cancel.isError && <span className="block text-danger">{errorText(cancel.error)}</span>}
      </InlineAlert>
    </div>
  );
}
