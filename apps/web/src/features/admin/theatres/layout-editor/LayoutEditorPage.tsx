import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { QueryError } from '../../../../design-system/States';
import { adminVenueKeys, fetchAdminHall, fetchLayoutSpec } from '../api';
import { LayoutEditor } from './LayoutEditor';
import { editableSpec, starterSpec } from './spec-builder';

/**
 * /admin/theatres/:venueId/halls/:hallId/layout. Starts from `?from=<layoutId>` when given,
 * otherwise from the hall's published layout, otherwise from a starter layout.
 */
export function LayoutEditorPage() {
  const { venueId = '', hallId = '' } = useParams();
  const [params] = useSearchParams();
  const hall = useQuery({
    queryKey: adminVenueKeys.hall(hallId),
    queryFn: ({ signal }) => fetchAdminHall(hallId, { signal }),
  });
  // The starting version is fixed once known: publishing changes the hall's active layout,
  // which must not reload the editor (and lose its state) underneath the admin.
  const from = params.get('from');
  const candidate = from ?? (hall.data ? (hall.data.activeLayout?.id ?? null) : undefined);
  const [pinned, setPinned] = useState<{ from: string | null; id: string | null } | null>(null);
  if (candidate !== undefined && (pinned === null || pinned.from !== from)) {
    setPinned({ from, id: candidate });
  }
  const sourceId = pinned?.id ?? null;
  const source = useQuery({
    queryKey: adminVenueKeys.spec(sourceId ?? ''),
    queryFn: ({ signal }) => fetchLayoutSpec(sourceId!, { signal }),
    enabled: sourceId !== null,
    staleTime: Infinity,
  });

  const title = hall.data ? `Layout of ${hall.data.name}` : 'Layout editor';
  const header = (
    <header className="mb-6">
      <title>{`${title} – Admin – Theatre Buddy`}</title>
      <nav aria-label="Breadcrumb" className="text-sm text-projector-muted">
        <Link to="/admin/theatres" className="hover:text-projector">
          Theatres
        </Link>{' '}
        ›{' '}
        <Link to={`/admin/theatres/${venueId}`} className="hover:text-projector">
          {hall.data?.venue.name ?? 'Theatre'}
        </Link>
      </nav>
      <h1 className="font-display text-3xl font-bold">{title}</h1>
    </header>
  );

  if (hall.isError) {
    return (
      <section>
        {header}
        <QueryError error={hall.error} onRetry={() => void hall.refetch()} />
      </section>
    );
  }
  if (hall.isPending || pinned === null || (sourceId !== null && source.isPending)) {
    return (
      <section>
        {header}
        <div aria-label="Loading the layout editor" className="grid gap-4 xl:grid-cols-2">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </section>
    );
  }
  if (source.isError) {
    return (
      <section>
        {header}
        <QueryError error={source.error} onRetry={() => void source.refetch()} />
      </section>
    );
  }

  const stored = source.data;
  const loaded = stored ? editableSpec(stored.spec) : null;
  if (hall.data.seatCategories.length === 0) {
    return (
      <section>
        {header}
        <InlineAlert title="Add seat categories first">
          Every seat belongs to a category (such as Classic or Recliner).{' '}
          <Link to={`/admin/theatres/${venueId}`} className="underline">
            Add categories to the theatre
          </Link>{' '}
          before designing the layout.
        </InlineAlert>
      </section>
    );
  }
  const initial = loaded ?? starterSpec(hall.data.seatCategories[0]!.code);
  const startedFrom = stored
    ? `version ${stored.version} (${stored.status.toLowerCase()})`
    : 'a starter layout (this hall has no layout yet)';

  return (
    <section>
      {header}
      <LayoutEditor
        key={stored?.id ?? 'starter'}
        hall={hall.data}
        initial={initial}
        initialDraft={
          stored && loaded && stored.status === 'DRAFT'
            ? { id: stored.id, version: stored.version, spec: initial }
            : null
        }
        startedFrom={startedFrom}
      />
    </section>
  );
}
