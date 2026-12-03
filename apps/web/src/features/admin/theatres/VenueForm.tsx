import {
  AMENITIES,
  AMENITY_LABELS,
  VENUE_STATUSES,
  VENUE_TYPES,
  type AdminCity,
} from '@theatre-buddy/contracts';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../../design-system/Button';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { TextField } from '../../../design-system/TextField';
import { VENUE_TYPE_LABELS } from './components';
import type { FormErrors, VenueFormValues } from './venue-form';

const STATUS_LABELS = { DRAFT: 'Draft (hidden)', ACTIVE: 'Active (on sale)', INACTIVE: 'Inactive' };

interface Props {
  initial: VenueFormValues;
  /** Only when creating: the theatre's city cannot change later. */
  cities?: AdminCity[];
  submitLabel: string;
  submitting: boolean;
  /** Client or server field errors, keyed by API field path. */
  errors: FormErrors;
  message: string | null;
  disabled?: boolean;
  onSubmit: (values: VenueFormValues) => void;
}

function Select({
  label,
  value,
  onChange,
  error,
  children,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  children: ReactNode;
  disabled?: boolean | undefined;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`rounded-md border bg-house-800 px-3 py-2.5 ${error ? 'border-danger' : 'border-house-600'}`}
      >
        {children}
      </select>
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Create or edit a theatre: identity, address, money settings, amenities, status. */
export function VenueForm({
  initial,
  cities,
  submitLabel,
  submitting,
  errors,
  message,
  disabled = false,
  onSubmit,
}: Props) {
  const [values, setValues] = useState(initial);
  const set = <K extends keyof VenueFormValues>(key: K, value: VenueFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const text = (key: keyof VenueFormValues) => ({
    value: values[key] as string,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as never),
    error: errors[key],
    disabled,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(values);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {message && (
        <InlineAlert tone="danger" title="The theatre couldn't be saved">
          {message}
        </InlineAlert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {cities && (
          <Select
            label="City"
            value={values.cityId}
            onChange={(v) => set('cityId', v)}
            error={errors.cityId}
          >
            <option value="">Choose a city</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}, {c.region}
              </option>
            ))}
          </Select>
        )}
        <TextField label="Name" autoComplete="off" {...text('name')} />
        <Select
          label="Type"
          value={values.venueType}
          onChange={(v) => set('venueType', v as VenueFormValues['venueType'])}
          disabled={disabled}
        >
          {VENUE_TYPES.map((t) => (
            <option key={t} value={t}>
              {VENUE_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
        <Select
          label="Status"
          value={values.status}
          onChange={(v) => set('status', v as VenueFormValues['status'])}
          error={errors.status}
          disabled={disabled}
        >
          {VENUE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <TextField label="Address" {...text('addressLine1')} />
        <TextField label="Address line 2 (optional)" {...text('addressLine2')} />
        <TextField label="Postal code" {...text('postalCode')} />
        <TextField label="Currency" hint="3-letter code, e.g. INR" {...text('currency')} />
        <TextField
          label="Time zone (optional)"
          hint="Defaults to the city's, e.g. Asia/Kolkata"
          {...text('timezone')}
        />
        <TextField label="Tax rate (%)" inputMode="decimal" {...text('taxRateBps')} />
        <TextField
          label="Convenience fee per booking"
          inputMode="decimal"
          hint={`In ${values.currency || 'the currency'}`}
          {...text('convenienceFeeMinor')}
        />
        <TextField
          label="Seat reservation time (minutes)"
          inputMode="numeric"
          hint="How long customers can hold seats before paying"
          {...text('holdTtlSeconds')}
        />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Amenities</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {AMENITIES.map((amenity) => (
            <label key={amenity} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={disabled}
                checked={values.amenities.includes(amenity)}
                onChange={(e) =>
                  set(
                    'amenities',
                    e.target.checked
                      ? [...values.amenities, amenity]
                      : values.amenities.filter((a) => a !== amenity),
                  )
                }
              />
              {AMENITY_LABELS[amenity]}
            </label>
          ))}
        </div>
      </fieldset>
      <DescriptionField
        value={values.description}
        onChange={(v) => set('description', v)}
        error={errors.description}
        disabled={disabled}
      />
      {!disabled && (
        <div>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

function DescriptionField(props: {
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Description (optional)
      </label>
      <textarea
        id={id}
        rows={3}
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.error ? true : undefined}
        onChange={(e) => props.onChange(e.target.value)}
        className="rounded-md border border-house-600 bg-house-800 px-3 py-2.5"
      />
      {props.error && <p className="text-sm text-danger">{props.error}</p>}
    </div>
  );
}
