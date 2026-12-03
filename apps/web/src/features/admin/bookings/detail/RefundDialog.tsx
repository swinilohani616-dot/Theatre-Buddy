import { adminRefundRequestSchema, formatMoney, type Money } from '@theatre-buddy/contracts';
import { useId, useState } from 'react';
import { ApiError } from '../../../../api/client';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Dialog } from '../../shows/ui/Dialog';

interface Props {
  bookingRef: string;
  total: Money;
  pending: boolean;
  error: unknown;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/** Full refund of a booking, with a reason and an explicit confirmation. */
export function RefundDialog({ bookingRef, total, pending, error, onConfirm, onClose }: Props) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  return (
    <Dialog title={`Refund booking ${bookingRef}?`} onClose={onClose}>
      <p className="text-sm text-projector-muted">
        The customer gets {formatMoney(total)} back in full, the seats go back on sale and the
        tickets stop working.
      </p>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = adminRefundRequestSchema.safeParse({ reason });
          if (!parsed.success) {
            setReasonError('Give a reason of at least 3 characters.');
            return;
          }
          setReasonError(null);
          onConfirm(parsed.data.reason);
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">
            Reason
          </label>
          <textarea
            id={id}
            rows={3}
            maxLength={300}
            value={reason}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? `${id}-error` : undefined}
            onChange={(event) => setReason(event.target.value)}
            className={`rounded-md border bg-house-800 px-3 py-2.5 text-projector ${
              reasonError ? 'border-danger' : 'border-house-600'
            }`}
          />
          {reasonError && (
            <p id={`${id}-error`} className="text-sm text-danger">
              {reasonError}
            </p>
          )}
        </div>
        {error !== null && error !== undefined && (
          <InlineAlert
            tone="danger"
            title={error instanceof ApiError ? error.message : 'The refund could not be started.'}
          />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep the booking
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? 'Refunding…' : `Refund ${formatMoney(total)}`}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
