import { useInfiniteQuery } from '@tanstack/react-query';
import type { AdminOperationsOptions, AdminShowListItem } from '@theatre-buddy/contracts';
import { useMemo, useState } from 'react';
import { Button, ButtonLink } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../../design-system/States';
import { adminShowKeys, fetchAdminShows } from '../api';
import { bulkSummary, type BulkOutcome } from '../model';
import { PageHeader } from '../ui/PageHeader';
import { useOperationsOptions } from '../useOptions';
import { BulkPriceDialog } from './BulkPriceDialog';
import { ShowFiltersBar } from './ShowFiltersBar';
import { ShowsTable } from './ShowsTable';
import { useBulkActions } from './useBulkActions';
import { toShowsQuery, useShowFilters } from './useShowFilters';

/** /admin/shows: every show the operator may see, filtered, with bulk actions. */
export function ShowsListPage() {
  const options = useOperationsOptions();
  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="Shows"
        actions={
          options.data?.venues.some((v) => v.canManage) && (
            <ButtonLink to="/admin/shows/new">Schedule shows</ButtonLink>
          )
        }
      />
      {options.isError ? (
        <QueryError error={options.error} onRetry={() => void options.refetch()} />
      ) : options.data ? (
        <ShowsList options={options.data} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </section>
  );
}

function ShowsList({ options }: { options: AdminOperationsOptions }) {
  const { filters, update } = useShowFilters();
  const query = toShowsQuery(filters);
  const shows = useInfiniteQuery({
    queryKey: adminShowKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      fetchAdminShows({ ...query, ...(pageParam && { cursor: pageParam }) }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = useMemo(() => shows.data?.pages.flatMap((p) => p.items) ?? [], [shows.data]);
  const categoryNames = useMemo(
    () => new Map(options.venues.flatMap((v) => v.categories.map((c) => [c.id, c.name]))),
    [options],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const selectedShows = items.filter((s) => selected.has(s.id));

  return (
    <div className="flex flex-col gap-4">
      <ShowFiltersBar
        options={options}
        filters={filters}
        onChange={(change) => {
          setSelected(new Set());
          update(change);
        }}
      />
      <BulkBar shows={selectedShows} options={options} onDone={() => setSelected(new Set())} />
      {shows.isError ? (
        <QueryError error={shows.error} onRetry={() => void shows.refetch()} />
      ) : shows.isPending ? (
        <div aria-label="Loading shows">
          <Skeleton className="h-64 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="No shows match">Change the filters, or schedule new shows.</EmptyState>
      ) : (
        <>
          <ShowsTable
            shows={items}
            categoryName={(id) => categoryNames.get(id) ?? 'Category'}
            selected={selected}
            onToggle={(id) =>
              setSelected((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onToggleAll={(all) => setSelected(all ? new Set(items.map((s) => s.id)) : new Set())}
          />
          {shows.hasNextPage && (
            <Button
              variant="secondary"
              className="self-center"
              disabled={shows.isFetchingNextPage}
              onClick={() => void shows.fetchNextPage()}
            >
              {shows.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Actions on the selected shows. Hidden while nothing is selected. */
function BulkBar({
  shows,
  options,
  onDone,
}: {
  shows: AdminShowListItem[];
  options: AdminOperationsOptions;
  onDone: () => void;
}) {
  const { sales, prices } = useBulkActions();
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<{ title: string; outcome?: BulkOutcome } | null>(null);
  const manageable = shows.filter((s) => s.canManage);

  const runSales = (open: boolean) =>
    sales.mutate(
      { shows: manageable, open },
      {
        onSuccess: (outcome) =>
          setResult({ title: bulkSummary(open ? 'Open sales' : 'Close sales', outcome), outcome }),
      },
    );

  return (
    <>
      {result && (
        <InlineAlert
          tone={result.outcome?.failures.length ? 'danger' : 'success'}
          title={result.title}
          action={
            <Button variant="ghost" onClick={() => setResult(null)}>
              Dismiss
            </Button>
          }
        >
          {result.outcome && result.outcome.failures.length > 0 && (
            <ul>
              {result.outcome.failures.map((f) => (
                <li key={f.showId}>
                  {f.label}: {f.message}
                </li>
              ))}
            </ul>
          )}
        </InlineAlert>
      )}
      {shows.length > 0 && (
        <div
          role="region"
          aria-label="Selected shows"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-house-600 p-3"
        >
          <span className="mr-2 text-sm">
            {shows.length} {shows.length === 1 ? 'show' : 'shows'} selected
          </span>
          {manageable.length > 0 ? (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit prices
              </Button>
              <Button variant="secondary" disabled={sales.isPending} onClick={() => runSales(true)}>
                Open sales
              </Button>
              <Button
                variant="secondary"
                disabled={sales.isPending}
                onClick={() => runSales(false)}
              >
                Close sales
              </Button>
            </>
          ) : (
            <span className="text-sm text-projector-muted">
              You can view these shows but not change them.
            </span>
          )}
        </div>
      )}
      {editing && (
        <BulkPriceDialog
          shows={manageable}
          options={options}
          saving={prices.isPending}
          error={prices.error}
          onClose={() => {
            prices.reset();
            setEditing(false);
          }}
          onSave={(list) =>
            prices.mutate(
              { showIds: manageable.map((s) => s.id), prices: list },
              {
                onSuccess: (response) => {
                  setEditing(false);
                  setResult({
                    title: `Prices updated for ${response.updated} ${response.updated === 1 ? 'show' : 'shows'}.`,
                  });
                  onDone();
                },
              },
            )
          }
        />
      )}
    </>
  );
}
