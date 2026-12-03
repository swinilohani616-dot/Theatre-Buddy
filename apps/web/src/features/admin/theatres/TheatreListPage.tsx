import { useInfiniteQuery } from '@tanstack/react-query';
import { VENUE_STATUSES } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useSession } from '../../../auth/session';
import { Button, ButtonLink } from '../../../design-system/Button';
import { Chip } from '../../../design-system/Chip';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { isPlatformAdmin } from '../access';
import { adminVenueKeys, fetchAdminVenues, type VenueStatus } from './api';
import { VenueStatusBadge } from './components';

const STATUS_FILTERS: { value: VenueStatus | null; label: string }[] = [
  { value: null, label: 'All' },
  ...VENUE_STATUSES.map((s) => ({ value: s, label: s[0] + s.slice(1).toLowerCase() })),
];

const parseStatus = (value: string | null): VenueStatus | undefined =>
  (VENUE_STATUSES as readonly string[]).includes(value ?? '') ? (value as VenueStatus) : undefined;

/** /admin/theatres: every theatre for platform admins, assigned theatres for staff. */
export function TheatreListPage() {
  const { user } = useSession();
  const admin = isPlatformAdmin(user);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = parseStatus(params.get('status'));
  const [search, setSearch] = useState(q);
  const filters = { q: q || undefined, status };

  const venues = useInfiniteQuery({
    queryKey: adminVenueKeys.list(filters),
    queryFn: ({ pageParam, signal }) => fetchAdminVenues(filters, pageParam, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

  const update = (key: string, value: string | undefined) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    update('q', search.trim() || undefined);
  }

  const items = venues.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="flex flex-col gap-6">
      <title>Theatres – Admin – Theatre Buddy</title>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Theatres</h1>
          <p className="text-sm text-projector-muted">
            {admin ? 'Every theatre on Theatre Buddy.' : 'The theatres you work at.'}
          </p>
        </div>
        {admin && <ButtonLink to="/admin/theatres/new">Add a theatre</ButtonLink>}
      </header>

      <div className="flex flex-wrap items-end gap-4">
        <form role="search" onSubmit={submitSearch} className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="admin-theatre-search" className="text-sm font-medium">
              Search by name or address
            </label>
            <input
              id="admin-theatre-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-64 rounded-md border border-house-600 bg-house-800 px-3 py-2"
            />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((f) => (
            <Chip
              key={f.label}
              selected={(f.value ?? undefined) === status}
              onClick={() => update('status', f.value ?? undefined)}
            >
              {f.label}
            </Chip>
          ))}
        </div>
      </div>

      {venues.isPending ? (
        <div aria-label="Loading theatres" className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : venues.isError ? (
        <QueryError error={venues.error} onRetry={() => void venues.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title={q || status ? 'No theatres match' : 'No theatres yet'}>
          {q || status
            ? 'Try another search or status.'
            : admin
              ? 'Add the first theatre to start selling tickets.'
              : 'Ask a platform admin to give you access to your theatre.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-house-700">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Theatres</caption>
            <thead className="bg-house-900 text-projector-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Theatre
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  City
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Halls
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  With layout
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((venue) => (
                <tr key={venue.id} className="border-t border-house-700">
                  <td className="px-4 py-3">
                    <Link
                      to={`/admin/theatres/${venue.id}`}
                      className="font-semibold hover:text-signal-text"
                    >
                      {venue.name}
                    </Link>
                    <p className="text-xs text-projector-muted">{venue.addressLine1}</p>
                  </td>
                  <td className="px-4 py-3">{venue.city.name}</td>
                  <td className="px-4 py-3">
                    <VenueStatusBadge status={venue.status} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{venue.hallCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{venue.hallsWithLayout}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {venues.hasNextPage && (
        <div>
          <Button
            variant="secondary"
            disabled={venues.isFetchingNextPage}
            onClick={() => void venues.fetchNextPage()}
          >
            {venues.isFetchingNextPage ? 'Loading…' : 'Show more theatres'}
          </Button>
        </div>
      )}
    </section>
  );
}
