import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdminSeatCategory, AdminVenueDetail } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { serverErrors } from '../../../auth/form-errors';
import { Button } from '../../../design-system/Button';
import { EmptyState } from '../../../design-system/States';
import { TextField } from '../../../design-system/TextField';
import { adminVenueKeys, createSeatCategory, updateSeatCategory } from './api';
import { toCategoryBody, type FormErrors } from './venue-form';

/**
 * Seat categories (Classic, Prime, Recliner…): layouts refer to them by code, shows price
 * them. The code cannot change once created, because layouts and prices depend on it.
 */
export function CategoriesPanel({ venue }: { venue: AdminVenueDetail }) {
  const canManage = venue.access.canManage;
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section aria-labelledby="categories-title" className="flex flex-col gap-4">
      <h2 id="categories-title" className="font-display text-2xl font-bold">
        Seat categories
      </h2>
      {venue.seatCategories.length === 0 ? (
        <EmptyState title="No seat categories yet">
          {canManage ? 'Add at least one category before designing a layout.' : 'None yet.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {venue.seatCategories.map((category) =>
            editing === category.id ? (
              <li key={category.id} className="rounded-md border border-aisle/60 p-4">
                <CategoryForm
                  venueId={venue.id}
                  category={category}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li
                key={category.id}
                className="flex flex-wrap items-center gap-3 rounded-md border border-house-700 px-4 py-2"
              >
                <span
                  aria-hidden="true"
                  className="size-4 rounded-sm"
                  style={{ backgroundColor: category.colorHex }}
                />
                <p className="font-semibold">{category.name}</p>
                <code className="text-xs text-projector-muted">{category.code}</code>
                <span className="text-xs text-projector-muted">order {category.sortOrder}</span>
                {canManage && (
                  <Button
                    variant="ghost"
                    className="ml-auto px-3 py-1"
                    onClick={() => setEditing(category.id)}
                    aria-label={`Edit ${category.name}`}
                  >
                    Edit
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {canManage && editing === null && (
        <details className="rounded-md border border-dashed border-house-600 p-4">
          <summary className="cursor-pointer font-semibold">Add a seat category</summary>
          <div className="mt-3">
            <CategoryForm venueId={venue.id} category={null} onDone={() => undefined} />
          </div>
        </details>
      )}
    </section>
  );
}

function CategoryForm({
  venueId,
  category,
  onDone,
}: {
  venueId: string;
  category: AdminSeatCategory | null;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState({
    code: category?.code ?? '',
    name: category?.name ?? '',
    colorHex: category?.colorHex ?? '#B9B0C4',
    sortOrder: String(category?.sortOrder ?? 0),
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({
      ...v,
      [key]: key === 'code' ? e.target.value.toUpperCase() : e.target.value,
    }));

  const save = useMutation({
    mutationFn: (body: { code: string; name: string; colorHex: string; sortOrder: number }) =>
      category
        ? updateSeatCategory(category.id, {
            name: body.name,
            colorHex: body.colorHex,
            sortOrder: body.sortOrder,
          })
        : createSeatCategory(venueId, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminVenueKeys.all });
      if (!category) setValues({ code: '', name: '', colorHex: '#B9B0C4', sortOrder: '0' });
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
    const parsed = toCategoryBody(values);
    if (!parsed.ok) {
      setErrors({
        ...parsed.errors,
        ...(parsed.errors.sortOrder && { sortOrder: 'Enter 0 to 1000' }),
      });
      return;
    }
    save.mutate(parsed.body);
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={category ? `Edit ${category.name}` : 'Add a seat category'}
      className="flex flex-col gap-3"
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <TextField
          label="Code"
          hint="e.g. PRIME"
          value={values.code}
          onChange={set('code')}
          error={errors.code}
          disabled={category !== null}
        />
        <TextField label="Name" value={values.name} onChange={set('name')} error={errors.name} />
        <TextField
          label="Colour"
          hint="Hex, e.g. #B4485F"
          value={values.colorHex}
          onChange={set('colorHex')}
          error={errors.colorHex}
        />
        <TextField
          label="Sort order"
          inputMode="numeric"
          value={values.sortOrder}
          onChange={set('sortOrder')}
          error={errors.sortOrder}
        />
      </div>
      {message && <p className="text-sm text-danger">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {category ? 'Save category' : 'Add category'}
        </Button>
        {category && (
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
