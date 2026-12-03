import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AuditListItem } from '@theatre-buddy/contracts';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../../design-system/Button';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { TextField } from '../../../design-system/TextField';
import { fetchLookups, peopleKeys } from '../users/api';
import { DataTable, formatInstant, headCell, Pager, SelectField } from '../users/PeopleUi';
import { usePagedCursor } from '../users/usePagedCursor';
import { auditKeys, fetchAuditFacets, fetchAuditPage, type AuditFilters } from './api';
import { AuditDrawer } from './AuditDrawer';

const FILTER_KEYS = [
  'actor',
  'action',
  'entityType',
  'entityId',
  'venueId',
  'fromDate',
  'toDate',
] as const satisfies (keyof AuditFilters)[];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function auditFiltersFromParams(params: URLSearchParams): AuditFilters {
  const filters: AuditFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key)?.trim();
    if (!value) continue;
    if ((key === 'fromDate' || key === 'toDate') && !DATE.test(value)) continue;
    filters[key] = value;
  }
  return filters;
}

/** "user.suspend" → also offer "user." to see every user action. */
function actionOptions(actions: string[]): string[] {
  const prefixes = new Set(actions.map((a) => `${a.split('.')[0]}.`));
  return [...prefixes, ...actions].sort();
}

/** Keeps a value from the URL selectable even before (or without) the facets listing it. */
function withCurrent(options: string[], current: string | undefined): string[] {
  return current && !options.includes(current) ? [...options, current] : options;
}

function Filters({ filters }: { filters: AuditFilters }) {
  const [, setParams] = useSearchParams();
  const [draft, setDraft] = useState<AuditFilters>(filters);
  const facets = useQuery({
    queryKey: auditKeys.facets,
    queryFn: ({ signal }) => fetchAuditFacets({ signal }),
    staleTime: 60_000,
  });
  const lookups = useQuery({
    queryKey: peopleKeys.lookups,
    queryFn: ({ signal }) => fetchLookups({ signal }),
    staleTime: 60_000,
  });
  const set = (key: keyof AuditFilters) => (value: string) =>
    setDraft((d) => ({ ...d, [key]: value || undefined }));
  const apply = (event: FormEvent) => {
    event.preventDefault();
    setParams(Object.fromEntries(Object.entries(draft).filter(([, v]) => v)));
  };
  const range = draft.fromDate && draft.toDate && draft.fromDate > draft.toDate;

  return (
    <form
      role="search"
      aria-label="Filter the audit log"
      onSubmit={apply}
      className="grid gap-3 rounded-lg bg-house-900 p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <TextField
        label="Actor (name or email)"
        value={draft.actor ?? ''}
        onChange={(e) => set('actor')(e.target.value)}
      />
      <SelectField
        label="Action"
        value={draft.action ?? ''}
        onChange={(e) => set('action')(e.target.value)}
      >
        <option value="">Any action</option>
        {withCurrent(actionOptions(facets.data?.actions ?? []), draft.action).map((a) => (
          <option key={a} value={a}>
            {a.endsWith('.') ? `${a}* (all)` : a}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Entity type"
        value={draft.entityType ?? ''}
        onChange={(e) => set('entityType')(e.target.value)}
      >
        <option value="">Any type</option>
        {withCurrent(facets.data?.entityTypes ?? [], draft.entityType).map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Entity id"
        value={draft.entityId ?? ''}
        onChange={(e) => set('entityId')(e.target.value)}
      />
      <SelectField
        label="Theatre"
        value={draft.venueId ?? ''}
        onChange={(e) => set('venueId')(e.target.value)}
      >
        <option value="">Any theatre</option>
        {lookups.data?.venues.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name} ({v.cityName})
          </option>
        ))}
      </SelectField>
      <TextField
        label="From"
        type="date"
        value={draft.fromDate ?? ''}
        onChange={(e) => set('fromDate')(e.target.value)}
      />
      <TextField
        label="To"
        type="date"
        value={draft.toDate ?? ''}
        error={range ? 'Must be on or after "From"' : undefined}
        onChange={(e) => set('toDate')(e.target.value)}
      />
      <div className="flex items-end gap-2">
        <Button type="submit" disabled={Boolean(range)}>
          Apply
        </Button>
        <Button variant="ghost" onClick={() => setParams({})}>
          Clear
        </Button>
      </div>
    </form>
  );
}

function AuditTable({
  items,
  onOpen,
}: {
  items: AuditListItem[];
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
}) {
  return (
    <DataTable caption="Audit log entries, newest first">
      <thead>
        <tr>
          <th scope="col" className={headCell}>
            When
          </th>
          <th scope="col" className={headCell}>
            Actor
          </th>
          <th scope="col" className={headCell}>
            Action
          </th>
          <th scope="col" className={headCell}>
            Entity
          </th>
          <th scope="col" className={headCell}>
            <span className="sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-house-900">
            <td className="whitespace-nowrap">{formatInstant(item.createdAt)}</td>
            <td>
              {item.actor ? (
                <>
                  {item.actor.fullName}
                  <span className="block text-projector-muted">{item.actor.email}</span>
                </>
              ) : (
                <span className="text-projector-muted">{item.actorType.toLowerCase()}</span>
              )}
            </td>
            <td className="font-mono text-xs">{item.action}</td>
            <td>
              {item.entityType}
              <span className="block max-w-[14rem] truncate font-mono text-xs text-projector-muted">
                {item.entityId}
              </span>
            </td>
            <td className="text-right">
              <button
                type="button"
                className="rounded-md border border-house-600 px-3 py-1.5 text-sm hover:bg-house-800"
                onClick={(e) => onOpen(item.id, e.currentTarget)}
                aria-label={`View ${item.action} at ${formatInstant(item.createdAt)}`}
              >
                View
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

/** `/admin/audit`: who changed what, with a before/after view of each entry. */
export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const filters = auditFiltersFromParams(params);
  const paging = usePagedCursor(JSON.stringify(filters));
  const openId = params.get('entry');
  const trigger = useRef<HTMLButtonElement | null>(null);

  const page = useQuery({
    queryKey: auditKeys.list(filters, paging.cursor),
    queryFn: ({ signal }) => fetchAuditPage(filters, paging.cursor, { signal }),
    placeholderData: keepPreviousData,
  });

  const open = (id: string, button: HTMLButtonElement) => {
    trigger.current = button;
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set('entry', id);
      return next;
    });
  };
  const close = useCallback(() => {
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete('entry');
      return next;
    });
    trigger.current?.focus();
  }, [setParams]);

  // The filter form is remounted when the filters in the URL change (not when only the
  // open entry changes), so its draft always starts from the applied filters.
  const filterKey = JSON.stringify(filters);
  return (
    <section className="flex flex-col gap-6">
      <title>Audit log – Admin – Theatre Buddy</title>
      <header>
        <h1 className="font-display text-3xl font-bold">Audit log</h1>
        <p className="mt-1 text-projector-muted">
          Every admin change, who made it and when. Open an entry to see what changed.
        </p>
      </header>
      <Filters key={filterKey} filters={filters} />
      <div aria-live="polite" aria-busy={page.isFetching}>
        {page.isPending ? (
          <div aria-label="Loading the audit log" className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : page.isError ? (
          <QueryError error={page.error} onRetry={() => void page.refetch()} />
        ) : page.data.items.length === 0 ? (
          <EmptyState title="No entries match">
            <p>Widen the date range or clear some filters.</p>
          </EmptyState>
        ) : (
          <>
            <AuditTable items={page.data.items} onOpen={open} />
            <Pager
              hasPrevious={paging.hasPrevious}
              hasNext={page.data.nextCursor !== null}
              onPrevious={paging.previous}
              onNext={() => page.data.nextCursor && paging.next(page.data.nextCursor)}
              busy={page.isFetching}
            />
          </>
        )}
      </div>
      {openId && <AuditDrawer id={openId} onClose={close} />}
    </section>
  );
}
