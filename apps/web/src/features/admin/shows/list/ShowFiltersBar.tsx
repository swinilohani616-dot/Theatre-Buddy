import { SHOW_STATUSES, type AdminOperationsOptions } from '@theatre-buddy/contracts';
import { Button } from '../../../../design-system/Button';
import { TextField } from '../../../../design-system/TextField';
import { SHOW_STATUS_LABEL } from '../model';
import { SelectField } from '../ui/SelectField';
import type { ShowFilters } from './useShowFilters';

interface Props {
  options: AdminOperationsOptions;
  filters: ShowFilters;
  onChange: (change: Partial<ShowFilters>) => void;
}

/** Theatre, hall, film, date and status filters for the shows list. */
export function ShowFiltersBar({ options, filters, onChange }: Props) {
  const venue = options.venues.find((v) => v.id === filters.venueId);
  const halls = venue ? venue.halls : [];
  return (
    <form
      role="search"
      aria-label="Filter shows"
      className="grid gap-3 rounded-lg bg-house-900 p-4 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(event) => event.preventDefault()}
    >
      <SelectField
        label="Theatre"
        placeholder="All theatres"
        value={filters.venueId}
        options={options.venues.map((v) => ({ value: v.id, label: v.name }))}
        onChange={(event) => onChange({ venueId: event.target.value })}
      />
      <SelectField
        label="Hall"
        placeholder={venue ? 'All halls' : 'Choose a theatre first'}
        value={filters.hallId}
        disabled={!venue}
        options={halls.map((h) => ({ value: h.id, label: h.name }))}
        onChange={(event) => onChange({ hallId: event.target.value })}
      />
      <SelectField
        label="Film"
        placeholder="All films"
        value={filters.eventId}
        options={options.events.map((e) => ({ value: e.id, label: e.title }))}
        onChange={(event) => onChange({ eventId: event.target.value })}
      />
      <TextField
        label="Date"
        type="date"
        value={filters.date}
        onChange={(event) => onChange({ date: event.target.value })}
      />
      <SelectField
        label="Status"
        placeholder="Any status"
        value={filters.status}
        options={SHOW_STATUSES.map((s) => ({ value: s, label: SHOW_STATUS_LABEL[s] }))}
        onChange={(event) => onChange({ status: event.target.value as ShowFilters['status'] })}
      />
      {(filters.venueId || filters.eventId || filters.date || filters.status) && (
        <div className="sm:col-span-2 lg:col-span-5">
          <Button
            variant="ghost"
            onClick={() => onChange({ venueId: '', hallId: '', eventId: '', date: '', status: '' })}
          >
            Clear filters
          </Button>
        </div>
      )}
    </form>
  );
}
