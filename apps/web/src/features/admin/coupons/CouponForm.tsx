import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminCoupon } from '@theatre-buddy/contracts';
import { useId, useState, type FormEvent } from 'react';
import { ApiError } from '../../../api/client';
import { Button } from '../../../design-system/Button';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { TextField } from '../../../design-system/TextField';
import { fetchLookups, peopleKeys } from '../users/api';
import { errorMessage, SelectField } from '../users/PeopleUi';
import { couponKeys, createCoupon, updateCoupon } from './api';
import {
  couponToForm,
  EMPTY_COUPON_FORM,
  fieldForPath,
  formToRequest,
  type CouponFormErrors,
  type CouponFormField,
  type CouponFormValues,
} from './coupon-form';

/**
 * Create or edit a coupon. Checks run in the browser with the same schema the API uses;
 * anything only the server can know (code taken, theatre missing) comes back as field errors.
 */
export function CouponForm({
  coupon,
  onDone,
  onCancel,
}: {
  coupon: AdminCoupon | null;
  onDone: (saved: AdminCoupon) => void;
  onCancel: () => void;
}) {
  const headingId = useId();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<CouponFormValues>(
    coupon ? couponToForm(coupon) : EMPTY_COUPON_FORM,
  );
  const [errors, setErrors] = useState<CouponFormErrors>({});
  const lookups = useQuery({
    queryKey: peopleKeys.lookups,
    queryFn: ({ signal }) => fetchLookups({ signal }),
    staleTime: 60_000,
  });

  const save = useMutation({
    mutationFn: async () => {
      const result = formToRequest(values);
      if (!result.ok) {
        setErrors(result.errors);
        return null;
      }
      const { status: _status, ...fields } = result.request;
      return coupon ? updateCoupon(coupon.id, fields) : createCoupon(result.request);
    },
    onSuccess: (saved) => {
      if (!saved) return;
      void queryClient.invalidateQueries({ queryKey: couponKeys.all });
      onDone(saved);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields.length > 0) {
        const next: CouponFormErrors = {};
        for (const f of error.fields) {
          const field = fieldForPath(f.path);
          if (field) next[field] = f.message;
        }
        setErrors(next);
      }
    },
  });

  const field = (name: CouponFormField) => ({
    value: values[name],
    error: errors[name],
    onChange: (e: { target: { value: string } }) => {
      setValues((v) => ({ ...v, [name]: e.target.value }));
      setErrors((current) => ({ ...current, [name]: undefined }));
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setErrors({});
    save.mutate();
  };

  const unmappedError =
    save.isError && !(save.error instanceof ApiError && save.error.fields.length > 0);
  return (
    <form
      aria-labelledby={headingId}
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4 rounded-lg border border-house-600 bg-house-900 p-5"
    >
      <h2 id={headingId} className="font-display text-xl font-bold">
        {coupon ? `Edit ${coupon.code}` : 'New coupon'}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Code"
          {...field('code')}
          hint="Letters, digits, - or _; 3–32 characters"
        />
        <TextField label="Description (optional)" {...field('description')} maxLength={200} />
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">Discount</legend>
        <div className="flex gap-4">
          {(['PERCENT', 'FLAT'] as const).map((type) => (
            <label key={type} className="flex items-center gap-2">
              <input
                type="radio"
                name="discount-type"
                value={type}
                checked={values.type === type}
                onChange={() => setValues((v) => ({ ...v, type }))}
              />
              {type === 'PERCENT' ? 'Percentage' : 'Fixed amount'}
            </label>
          ))}
        </div>
        {values.type === 'PERCENT' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Percent off" inputMode="decimal" {...field('percent')} />
            <TextField
              label="Maximum discount, ₹ (optional)"
              inputMode="decimal"
              {...field('cap')}
            />
          </div>
        ) : (
          <TextField label="Amount off, ₹" inputMode="decimal" {...field('amount')} />
        )}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Minimum order, ₹ (optional)"
          inputMode="decimal"
          hint="Before discount"
          {...field('minOrder')}
        />
        <TextField
          label="Uses in total (optional)"
          inputMode="numeric"
          {...field('usageLimitTotal')}
        />
        <TextField
          label="Uses per customer (optional)"
          inputMode="numeric"
          {...field('usageLimitPerUser')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Valid from (optional)" type="datetime-local" {...field('validFrom')} />
        <TextField
          label="Valid until (optional)"
          type="datetime-local"
          hint="Stops working at this moment"
          {...field('validUntil')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Theatre" {...field('venueId')} disabled={!lookups.data}>
          <option value="">Every theatre</option>
          {lookups.data?.venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.cityName})
            </option>
          ))}
        </SelectField>
        <SelectField label="Movie" {...field('eventId')} disabled={!lookups.data}>
          <option value="">Every movie</option>
          {lookups.data?.events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
              {e.status === 'DRAFT' ? ' (draft)' : ''}
            </option>
          ))}
        </SelectField>
      </div>
      {lookups.isError && (
        <p role="alert" className="text-sm text-danger">
          Theatres and movies could not be loaded, so the coupon can only apply everywhere.
        </p>
      )}
      {Object.values(errors).some(Boolean) && (
        <p role="alert" className="text-sm text-danger">
          Some fields need attention.
        </p>
      )}
      {unmappedError && (
        <InlineAlert tone="danger" title="The coupon was not saved">
          {errorMessage(save.error)}
        </InlineAlert>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : coupon ? 'Save changes' : 'Create coupon'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
