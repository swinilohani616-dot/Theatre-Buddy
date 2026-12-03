import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  SHOW_FORMATS,
  type AdminHallSummary,
  type AdminVenueDetail,
} from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { serverErrors } from '../../../auth/form-errors';
import { Button, ButtonLink } from '../../../design-system/Button';
import { EmptyState } from '../../../design-system/States';
import { TextField } from '../../../design-system/TextField';
import { adminVenueKeys, createHall, updateHall } from './api';
import { HallStatusBadge } from './components';
import { toHallBody, type FormErrors } from './venue-form';

/** Halls of a theatre: their layout status, a link to the layout editor, add and edit. */
export function HallsPanel({ venue }: { venue: AdminVenueDetail }) {
  const canManage = venue.access.canManage;
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section aria-labelledby="halls-title" className="flex flex-col gap-4">
      <h2 id="halls-title" className="font-display text-2xl font-bold">
        Halls
      </h2>
      {venue.halls.length === 0 ? (
        <EmptyState title="No halls yet">
          {canManage ? 'Add a hall, then design its seat layout.' : 'This theatre has no halls.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {venue.halls.map((hall) =>
            editing === hall.id ? (
              <li key={hall.id} className="rounded-md border border-aisle/60 p-4">
                <HallForm venueId={venue.id} hall={hall} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li
                key={hall.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-house-700 px-4 py-3"
              >
                <div className="min-w-40">
                  <p className="font-semibold">{hall.name}</p>
                  <p className="text-xs text-projector-muted">{hall.formats.join(' · ')}</p>
                </div>
                <HallStatusBadge status={hall.status} />
                <p className="text-sm text-projector-muted">
                  {hall.activeLayout
                    ? `Layout version ${hall.activeLayout.version}, ${hall.activeLayout.seatCount} seats`
                    : 'No published layout'}
                  {hall.draftCount > 0 &&
                    ` · ${hall.draftCount} draft${hall.draftCount > 1 ? 's' : ''}`}
                </p>
                <div className="ml-auto flex gap-2">
                  <ButtonLink
                    variant="secondary"
                    className="px-3 py-1.5"
                    to={`/admin/theatres/${venue.id}/halls/${hall.id}/layout`}
                    aria-label={`${canManage ? 'Edit' : 'View'} the layout of ${hall.name}`}
                  >
                    {canManage ? 'Edit layout' : 'View layout'}
                  </ButtonLink>
                  {canManage && (
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5"
                      onClick={() => setEditing(hall.id)}
                      aria-label={`Edit ${hall.name}`}
                    >
                      Edit
                    </Button>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {canManage && editing === null && (
        <details className="rounded-md border border-dashed border-house-600 p-4">
          <summary className="cursor-pointer font-semibold">Add a hall</summary>
          <div className="mt-3">
            <HallForm venueId={venue.id} hall={null} onDone={() => undefined} />
          </div>
        </details>
      )}
    </section>
  );
}

function HallForm({
  venueId,
  hall,
  onDone,
}: {
  venueId: string;
  hall: AdminHallSummary | null;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(hall?.name ?? '');
  const [formats, setFormats] = useState<string[]>(hall?.formats ?? ['2D']);
  const [active, setActive] = useState(hall ? hall.status === 'ACTIVE' : true);
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: { name: string; formats: string[] }) =>
      hall
        ? updateHall(hall.id, { ...body, status: active ? 'ACTIVE' : 'INACTIVE' })
        : createHall(venueId, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminVenueKeys.detail(venueId) });
      if (!hall) {
        setName('');
        setFormats(['2D']);
      }
      setErrors({});
      setMessage(null);
      onDone();
    },
    onError: (error) => {
      const mapped = serverErrors(error);
      setErrors(mapped.fields);
      setMessage(mapped.message);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = toHallBody({ name, formats });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    save.mutate(parsed.body);
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={hall ? `Edit ${hall.name}` : 'Add a hall'}
      className="flex flex-col gap-3"
    >
      <TextField
        label="Hall name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        className="max-w-sm"
      />
      <fieldset aria-describedby={errors.formats ? 'hall-formats-error' : undefined}>
        <legend className="mb-1 text-sm font-medium">Formats</legend>
        <div className="flex flex-wrap gap-4">
          {SHOW_FORMATS.map((format) => (
            <label key={format} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={formats.includes(format)}
                onChange={(e) =>
                  setFormats(
                    e.target.checked ? [...formats, format] : formats.filter((f) => f !== format),
                  )
                }
              />
              {format}
            </label>
          ))}
        </div>
        {errors.formats && (
          <p id="hall-formats-error" className="mt-1 text-sm text-danger">
            Choose at least one format
          </p>
        )}
      </fieldset>
      {hall && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active (inactive halls can't get new shows)
        </label>
      )}
      {message && <p className="text-sm text-danger">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {hall ? 'Save hall' : 'Add hall'}
        </Button>
        {hall && (
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
