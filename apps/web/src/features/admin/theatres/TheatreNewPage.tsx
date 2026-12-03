import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { serverErrors } from '../../../auth/form-errors';
import { useSession } from '../../../auth/session';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { Skeleton } from '../../../design-system/Skeleton';
import { QueryError } from '../../../design-system/States';
import { isPlatformAdmin } from '../access';
import { adminVenueKeys, createVenue, fetchAdminCities } from './api';
import { VenueForm } from './VenueForm';
import {
  EMPTY_VENUE,
  toCreateVenue,
  type FormErrors,
  type VenueFormValues,
  venueServerFields,
} from './venue-form';

/** /admin/theatres/new: platform admins add a theatre (then its halls and categories). */
export function TheatreNewPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const cities = useQuery({
    queryKey: adminVenueKeys.cities,
    queryFn: ({ signal }) => fetchAdminCities({ signal }),
    enabled: isPlatformAdmin(user),
  });
  const create = useMutation({
    mutationFn: createVenue,
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: adminVenueKeys.all });
      await navigate(`/admin/theatres/${id}`);
    },
    onError: (error) => {
      const mapped = serverErrors(error);
      setErrors(venueServerFields(mapped.fields));
      setMessage(mapped.message);
    },
  });

  function submit(values: VenueFormValues) {
    const parsed = toCreateVenue(values);
    setMessage(null);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    create.mutate(parsed.body);
  }

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <title>Add a theatre – Admin – Theatre Buddy</title>
      <nav aria-label="Breadcrumb" className="text-sm text-projector-muted">
        <Link to="/admin/theatres" className="hover:text-projector">
          Theatres
        </Link>
      </nav>
      <h1 className="font-display text-3xl font-bold">Add a theatre</h1>
      {!isPlatformAdmin(user) ? (
        <InlineAlert title="Only platform admins can add theatres">
          Ask a platform admin to add your theatre and give you access to it.
        </InlineAlert>
      ) : cities.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : cities.isError ? (
        <QueryError error={cities.error} onRetry={() => void cities.refetch()} />
      ) : (
        <VenueForm
          initial={EMPTY_VENUE}
          cities={cities.data}
          submitLabel="Add theatre"
          submitting={create.isPending}
          errors={errors}
          message={message}
          onSubmit={submit}
        />
      )}
    </section>
  );
}
