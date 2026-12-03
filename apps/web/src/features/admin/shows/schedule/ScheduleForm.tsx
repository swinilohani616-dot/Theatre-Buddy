import type { AdminOperationsOptions, ShowFormat } from '@theatre-buddy/contracts';
import { Button } from '../../../../design-system/Button';
import { Chip } from '../../../../design-system/Chip';
import { TextField } from '../../../../design-system/TextField';
import { PriceInputs } from '../ui/PriceInputs';
import { SelectField } from '../ui/SelectField';
import { WEEKDAYS, type ScheduleDraft, type ScheduleErrors } from './schedule-form';

interface Props {
  options: AdminOperationsOptions;
  draft: ScheduleDraft;
  errors: ScheduleErrors;
  onChange: (change: Partial<ScheduleDraft>) => void;
}

/** The scheduler's fields: where, what, which days and times, and optional prices. */
export function ScheduleForm({ options, draft, errors, onChange }: Props) {
  const venues = options.venues.filter((v) => v.canManage);
  const venue = venues.find((v) => v.id === draft.venueId);
  const hall = venue?.halls.find((h) => h.id === draft.hallId);
  const priceErrors = Object.fromEntries(
    Object.entries(errors)
      .filter(([key]) => key.startsWith('price:'))
      .map(([key, value]) => [key.slice('price:'.length), value]),
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Theatre"
          placeholder="Choose a theatre"
          value={draft.venueId}
          error={errors.venueId}
          options={venues.map((v) => ({ value: v.id, label: v.name }))}
          onChange={(event) =>
            onChange({ venueId: event.target.value, hallId: '', format: '', prices: {} })
          }
        />
        <SelectField
          label="Hall"
          placeholder={venue ? 'Choose a hall' : 'Choose a theatre first'}
          disabled={!venue}
          value={draft.hallId}
          error={errors.hallId}
          options={(venue?.halls ?? [])
            .filter((h) => h.active)
            .map((h) => ({
              value: h.id,
              label: h.hasLayout ? h.name : `${h.name} (no layout yet)`,
            }))}
          onChange={(event) => {
            const next = venue?.halls.find((h) => h.id === event.target.value);
            onChange({
              hallId: event.target.value,
              format: next?.formats.length === 1 ? next.formats[0]! : '',
            });
          }}
        />
        <SelectField
          label="Film"
          placeholder="Choose a film"
          value={draft.eventId}
          error={errors.eventId}
          options={options.events.map((e) => ({
            value: e.id,
            label: e.status === 'PUBLISHED' ? e.title : `${e.title} (${e.status.toLowerCase()})`,
          }))}
          onChange={(event) => onChange({ eventId: event.target.value })}
        />
        <SelectField
          label="Format"
          placeholder={hall ? 'Choose a format' : 'Choose a hall first'}
          disabled={!hall}
          value={draft.format}
          error={errors.format}
          options={(hall?.formats ?? []).map((f) => ({ value: f, label: f }))}
          onChange={(event) => onChange({ format: event.target.value as ShowFormat | '' })}
        />
        <TextField
          label="First day"
          type="date"
          value={draft.startDate}
          error={errors.startDate}
          onChange={(event) => onChange({ startDate: event.target.value })}
        />
        <TextField
          label="Last day"
          type="date"
          value={draft.endDate}
          error={errors.endDate}
          hint={
            venue
              ? `Dates and times are in the theatre's time zone (${venue.timezone}).`
              : undefined
          }
          onChange={(event) => onChange({ endDate: event.target.value })}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Start times</legend>
        <ul className="flex flex-wrap gap-3">
          {draft.times.map((time, index) => (
            <li key={index} className="flex items-end gap-1">
              <TextField
                label={`Start time ${index + 1}`}
                type="time"
                value={time}
                error={errors[`times.${index}`]}
                onChange={(event) =>
                  onChange({
                    times: draft.times.map((t, i) => (i === index ? event.target.value : t)),
                  })
                }
              />
              {draft.times.length > 1 && (
                <Button
                  variant="ghost"
                  aria-label={`Remove start time ${index + 1}`}
                  onClick={() => onChange({ times: draft.times.filter((_, i) => i !== index) })}
                >
                  ×
                </Button>
              )}
            </li>
          ))}
        </ul>
        {errors.times && <p className="text-sm text-danger">{errors.times}</p>}
        {draft.times.length < 12 && (
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => onChange({ times: [...draft.times, ''] })}
          >
            Add a start time
          </Button>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Days of the week</legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((weekday) => {
            const on = draft.daysOfWeek.includes(weekday.day);
            return (
              <Chip
                key={weekday.day}
                selected={on}
                aria-label={weekday.name}
                onClick={() =>
                  onChange({
                    daysOfWeek: on
                      ? draft.daysOfWeek.filter((d) => d !== weekday.day)
                      : [...draft.daysOfWeek, weekday.day].sort(),
                  })
                }
              >
                {weekday.short}
              </Chip>
            );
          })}
        </div>
        {errors.daysOfWeek && <p className="text-sm text-danger">{errors.daysOfWeek}</p>}
      </fieldset>

      {venue && venue.categories.length > 0 && (
        <PriceInputs
          categories={venue.categories}
          draft={draft.prices}
          errors={priceErrors}
          onChange={(prices) => onChange({ prices })}
          hint="Optional. Every category needs a price before sales can open."
        />
      )}
    </div>
  );
}
