import { BOOKING_STATUSES, type AdminOperationsOptions } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Button } from '../../../design-system/Button';
import { TextField } from '../../../design-system/TextField';
import { SelectField } from '../shows/ui/SelectField';
import { BOOKING_STATUS_LABEL, toBookingsQuery, type BookingSearch } from './search';

interface Props {
  initial: BookingSearch;
  venues: AdminOperationsOptions['venues'];
  onSearch: (search: BookingSearch) => void;
}

/** Search by booking reference, customer email, theatre, show date and status. */
export function BookingSearchForm({ initial, venues, onSearch }: Props) {
  const [search, setSearch] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (change: Partial<BookingSearch>) => setSearch((s) => ({ ...s, ...change }));

  return (
    <form
      role="search"
      aria-label="Search bookings"
      noValidate
      className="grid gap-3 rounded-lg bg-house-900 p-4 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(event) => {
        event.preventDefault();
        const result = toBookingsQuery(search);
        setErrors(result.ok ? {} : result.errors);
        if (result.ok) onSearch(search);
      }}
    >
      <TextField
        label="Booking reference"
        value={search.ref}
        error={errors.ref}
        autoCapitalize="characters"
        onChange={(event) => set({ ref: event.target.value })}
      />
      <TextField
        label="Customer email"
        type="search"
        value={search.email}
        error={errors.email}
        onChange={(event) => set({ email: event.target.value })}
      />
      <SelectField
        label="Theatre"
        placeholder="All theatres"
        value={search.venueId}
        options={venues.map((v) => ({ value: v.id, label: v.name }))}
        onChange={(event) => set({ venueId: event.target.value })}
      />
      <TextField
        label="Show date"
        type="date"
        value={search.date}
        error={errors.date}
        onChange={(event) => set({ date: event.target.value })}
      />
      <SelectField
        label="Status"
        placeholder="Any status"
        value={search.status}
        options={BOOKING_STATUSES.map((s) => ({ value: s, label: BOOKING_STATUS_LABEL[s] }))}
        onChange={(event) => set({ status: event.target.value as BookingSearch['status'] })}
      />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
        <Button type="submit">Search</Button>
        {search.showId && (
          <span className="text-sm text-projector-muted">
            Only bookings for one show.{' '}
            <button
              type="button"
              className="text-signal-text hover:underline"
              onClick={() => set({ showId: '' })}
            >
              Remove
            </button>
          </span>
        )}
      </div>
    </form>
  );
}
