import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { STAFF_ROLES, type AdminUserDetail, type StaffRole } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../design-system/Button';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { assignStaff, fetchLookups, peopleKeys, STAFF_ROLE_LABELS, unassignStaff } from './api';
import { ConfirmButton } from './ConfirmButton';
import { errorMessage, SelectField } from './PeopleUi';

/** Theatre staff assignments: who manages, sells or scans at which theatre. */
export function UserStaffRoles({ user }: { user: AdminUserDetail }) {
  const queryClient = useQueryClient();
  const lookups = useQuery({
    queryKey: peopleKeys.lookups,
    queryFn: ({ signal }) => fetchLookups({ signal }),
    staleTime: 60_000,
  });
  const [venueId, setVenueId] = useState('');
  const [role, setRole] = useState<StaffRole>('VENUE_MANAGER');
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: peopleKeys.user(user.id) });
    void queryClient.invalidateQueries({ queryKey: peopleKeys.usersAll });
  };
  const assign = useMutation({
    mutationFn: () => assignStaff(user.id, { venueId, role }),
    onSuccess: () => {
      setVenueId('');
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (assignmentId: string) => unassignStaff(user.id, assignmentId),
    onSuccess: refresh,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (venueId) assign.mutate();
  };

  const isAdmin = user.role === 'PLATFORM_ADMIN';
  return (
    <section aria-labelledby="staff-heading" className="rounded-lg bg-house-900 p-5">
      <h2 id="staff-heading" className="font-display text-xl font-bold">
        Theatre staff
      </h2>
      {user.staffRoles.length === 0 ? (
        <p className="mt-2 text-sm text-projector-muted">Not assigned to any theatre.</p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-house-800">
          {user.staffRoles.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                <span className="font-semibold">{a.venueName}</span>
                <span className="text-projector-muted">
                  {' '}
                  · {a.cityName} · {STAFF_ROLE_LABELS[a.role]}
                </span>
              </span>
              <ConfirmButton
                label="Remove"
                variant="ghost"
                question={`Remove ${STAFF_ROLE_LABELS[a.role].toLowerCase()} at ${a.venueName}?`}
                confirmLabel="Remove"
                busy={remove.isPending}
                onConfirm={() => remove.mutate(a.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {user.role === 'CUSTOMER' && user.staffRoles.length > 0 && (
        <p className="mt-2 text-sm text-projector-muted">
          These assignments have no effect while the account is a customer.
        </p>
      )}
      {isAdmin ? (
        <p className="mt-3 text-sm text-projector-muted">
          Platform admins manage every theatre; no assignment is needed.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
          <SelectField
            label="Theatre"
            className="w-full"
            value={venueId}
            required
            disabled={!lookups.data}
            onChange={(e) => setVenueId(e.target.value)}
          >
            <option value="">{lookups.isPending ? 'Loading theatres…' : 'Choose a theatre'}</option>
            {lookups.data?.venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.cityName})
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Staff role"
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
          >
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {STAFF_ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <Button type="submit" disabled={!venueId || assign.isPending}>
            {assign.isPending ? 'Assigning…' : 'Assign'}
          </Button>
        </form>
      )}
      {user.role === 'CUSTOMER' && !isAdmin && (
        <p className="mt-2 text-sm text-projector-muted">
          Assigning a theatre makes this customer theatre staff.
        </p>
      )}
      {lookups.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          Theatres could not be loaded. Reload the page to try again.
        </p>
      )}
      {(assign.isError || remove.isError) && (
        <div className="mt-3">
          <InlineAlert tone="danger" title="That change was not made">
            {errorMessage(assign.error ?? remove.error)}
          </InlineAlert>
        </div>
      )}
    </section>
  );
}
