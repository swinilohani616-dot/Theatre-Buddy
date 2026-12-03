import { cancelShowRequestSchema } from '@theatre-buddy/contracts';
import { useId, useState } from 'react';
import { ApiError } from '../../../../api/client';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Dialog } from '../ui/Dialog';

interface Props {
  title: string;
  confirmedBookings: number;
  pending: boolean;
  error: unknown;
  onConfirm: (body: { reason: string; notifyCustomers: boolean }) => void;
  onClose: () => void;
}

/** Asks why, whether to email customers, and for an explicit confirmation before cancelling. */
export function CancelShowDialog({
  title,
  confirmedBookings,
  pending,
  error,
  onConfirm,
  onClose,
}: Props) {
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const submit = () => {
    const parsed = cancelShowRequestSchema.safeParse({ reason, notifyCustomers: notify });
    if (!parsed.success || reason.trim().length < 3) {
      setReasonError('Give a reason of at least 3 characters (customers may see it).');
      return;
    }
    setReasonError(null);
    onConfirm(parsed.data);
  };

  return (
    <Dialog title={`Cancel ${title}?`} onClose={onClose}>
      <p className="text-sm text-projector-muted">
        Sales stop at once. {confirmedBookings} confirmed{' '}
        {confirmedBookings === 1 ? 'booking is' : 'bookings are'} refunded in full and their tickets
        stop working. This cannot be undone.
      </p>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={reasonId} className="text-sm font-medium">
            Reason
          </label>
          <textarea
            id={reasonId}
            rows={3}
            value={reason}
            maxLength={300}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? `${reasonId}-error` : undefined}
            onChange={(event) => setReason(event.target.value)}
            className={`rounded-md border bg-house-800 px-3 py-2.5 text-projector ${
              reasonError ? 'border-danger' : 'border-house-600'
            }`}
          />
          {reasonError && (
            <p id={`${reasonId}-error`} className="text-sm text-danger">
              {reasonError}
            </p>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          Email customers about the cancellation
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I understand that this cancels the show and refunds every booking
        </label>
        {error !== null && error !== undefined && (
          <InlineAlert
            tone="danger"
            title={error instanceof ApiError ? error.message : 'The show could not be cancelled.'}
          />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep the show
          </Button>
          <Button type="submit" disabled={!confirmed || pending}>
            {pending ? 'Cancelling…' : 'Cancel show and refund'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
