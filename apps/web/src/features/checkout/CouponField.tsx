import { couponCodeSchema, type QuoteCoupon } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../design-system/Button';
import { TextField } from '../../design-system/TextField';
import { COUPON_REASON_TEXT } from './messages';

interface CouponFieldProps {
  /** The code currently sent with the quote, if any. */
  applied: string | null;
  /** The server's verdict on `applied` (from the quote). */
  outcome: QuoteCoupon | null;
  checking: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
}

/**
 * Coupon entry. The format is checked here with the same schema as the server; whether the
 * coupon applies is decided only by the server's quote.
 */
export function CouponField({ applied, outcome, checking, onApply, onRemove }: CouponFieldProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = couponCodeSchema.safeParse(value);
    if (!parsed.success) {
      setError('Codes are 3–32 letters, digits, “-” or “_”.');
      return;
    }
    setError(undefined);
    onApply(parsed.data);
  }

  if (applied && outcome?.applied) {
    return (
      <div className="flex items-center justify-between gap-3" role="status">
        <p className="text-sm">
          Coupon <span className="font-semibold">{applied}</span> applied
        </p>
        <Button variant="ghost" onClick={onRemove}>
          Remove
        </Button>
      </div>
    );
  }

  const rejection =
    applied && outcome && !outcome.applied ? COUPON_REASON_TEXT[outcome.reason] : undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="flex items-start gap-3">
      <TextField
        label="Coupon code"
        name="coupon"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoComplete="off"
        error={error ?? rejection}
        className="flex-1"
      />
      <Button
        type="submit"
        variant="secondary"
        className="mt-7"
        disabled={checking || value.trim() === ''}
      >
        {checking ? 'Checking…' : 'Apply'}
      </Button>
    </form>
  );
}
