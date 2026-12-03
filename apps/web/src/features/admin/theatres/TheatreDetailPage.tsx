import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminVenueDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { serverErrors } from '../../../auth/form-errors';
import { Button } from '../../../design-system/Button';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { Skeleton } from '../../../design-system/Skeleton';
import { QueryError } from '../../../design-system/States';
import { adminVenueKeys, fetchAdminVenue, updateVenue } from './api';
import { CategoriesPanel } from './CategoriesPanel';
import { VenueStatusBadge } from './components';
import { HallsPanel } from './HallsPanel';
import { VenueForm } from './VenueForm';
import {
  toUpdateVenue,
  venueFormValues,
  type FormErrors,
  type VenueFormValues,
  venueServerFields,
} from './venue-form';

/** /admin/theatres/:venueId: halls, seat categories and the theatre's settings. */
export function TheatreDetailPage() {
  const { venueId = '' } = useParams();
  const venue = useQuery({
    queryKey: adminVenueKeys.detail(venueId),
    queryFn: ({ signal }) => fetchAdminVenue(venueId, { signal }),
  });

  return (
    <section className="flex flex-col gap-8">
      <title>{`${venue.data?.name ?? 'Theatre'} – Admin – Theatre Buddy`}</title>
      <nav aria-label="Breadcrumb" className="text-sm text-projector-muted">
        <Link to="/admin/theatres" className="hover:text-projector">
          Theatres
        </Link>
      </nav>
      {venue.isPending ? (
        <div aria-label="Loading the theatre" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : venue.isError ? (
        <QueryError error={venue.error} onRetry={() => void venue.refetch()} />
      ) : (
        <TheatreDetail venue={venue.data} />
      )}
    </section>
  );
}

function TheatreDetail({ venue }: { venue: AdminVenueDetail }) {
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canManage = venue.access.canManage;

  const save = useMutation({
    mutationFn: (body: Parameters<typeof updateVenue>[1]) => updateVenue(venue.id, body),
    onSuccess: async (_result, body) => {
      setErrors({});
      setMessage(null);
      setNotice(
        body.status && body.status !== venue.status
          ? `The theatre is now ${body.status.toLowerCase()}.`
          : 'Changes saved.',
      );
      await queryClient.invalidateQueries({ queryKey: adminVenueKeys.all });
    },
    onError: (error) => {
      const mapped = serverErrors(error);
      setErrors(venueServerFields(mapped.fields));
      setMessage(mapped.message);
      setNotice(null);
    },
  });

  function submit(values: VenueFormValues) {
    const parsed = toUpdateVenue(values);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setNotice(null);
      return;
    }
    save.mutate(parsed.body);
  }

  const deactivate = venue.status === 'ACTIVE';

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">{venue.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-projector-muted">
            <VenueStatusBadge status={venue.status} /> {venue.addressLine1}, {venue.city.name}
          </p>
        </div>
        {canManage && (
          <Button
            variant={deactivate ? 'secondary' : 'primary'}
            disabled={save.isPending}
            onClick={() => save.mutate({ status: deactivate ? 'INACTIVE' : 'ACTIVE' })}
          >
            {deactivate ? 'Deactivate theatre' : 'Activate theatre'}
          </Button>
        )}
      </header>
      {notice && (
        <p role="status" className="text-sm text-success">
          {notice}
        </p>
      )}
      {!canManage && (
        <InlineAlert title="View only">
          You can see this theatre; only its managers can change it.
        </InlineAlert>
      )}

      <HallsPanel venue={venue} />
      <CategoriesPanel venue={venue} />

      <section aria-labelledby="venue-settings-title" className="flex flex-col gap-4">
        <h2 id="venue-settings-title" className="font-display text-2xl font-bold">
          Settings
        </h2>
        <VenueForm
          key={venue.updatedAt}
          initial={venueFormValues(venue)}
          submitLabel="Save changes"
          submitting={save.isPending}
          errors={errors}
          message={message}
          disabled={!canManage}
          onSubmit={submit}
        />
      </section>
    </>
  );
}
