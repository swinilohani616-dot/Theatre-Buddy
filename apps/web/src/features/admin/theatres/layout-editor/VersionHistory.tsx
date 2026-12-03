import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../../design-system/Button';
import { Skeleton } from '../../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../../design-system/States';
import { adminVenueKeys, fetchLayoutVersions } from '../api';

const STATUS_LABELS = { DRAFT: 'Draft', PUBLISHED: 'Published', ARCHIVED: 'Archived' } as const;

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

interface Props {
  hallId: string;
  canManage: boolean;
  busy: boolean;
  onLoad: (layoutId: string) => void;
  onPublish: (layoutId: string) => void;
}

/**
 * Every version of the hall's layout, newest first. Published versions never change (shows
 * keep the version they were scheduled with); any version can be loaded as a starting point.
 */
export function VersionHistory({ hallId, canManage, busy, onLoad, onPublish }: Props) {
  const versions = useQuery({
    queryKey: adminVenueKeys.versions(hallId),
    queryFn: ({ signal }) => fetchLayoutVersions(hallId, { signal }),
  });

  return (
    <section aria-labelledby="layout-versions-title" className="flex flex-col gap-3">
      <h2 id="layout-versions-title" className="font-display text-xl font-bold">
        Version history
      </h2>
      {versions.isPending ? (
        <div aria-label="Loading versions" className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : versions.isError ? (
        <QueryError error={versions.error} onRetry={() => void versions.refetch()} />
      ) : versions.data.items.length === 0 ? (
        <EmptyState title="No versions yet">
          Save a draft or publish to create the first version.
        </EmptyState>
      ) : (
        <ol className="flex flex-col gap-2">
          {versions.data.items.map((v) => (
            <li
              key={v.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-house-700 px-3 py-2"
            >
              <p className="font-semibold">Version {v.version}</p>
              <p className="text-sm text-projector-muted">
                {STATUS_LABELS[v.status]}
                {v.active && ' · active for new shows'} · {v.seatCount} seats ·{' '}
                {dateTime(v.publishedAt ?? v.createdAt)}
                {v.createdBy && ` · ${v.createdBy}`}
              </p>
              <div className="ml-auto flex gap-1">
                <Button
                  variant="ghost"
                  className="px-2 py-1"
                  disabled={busy}
                  onClick={() => onLoad(v.id)}
                  aria-label={`Load version ${v.version} into the editor`}
                >
                  Load
                </Button>
                {canManage && v.status === 'DRAFT' && (
                  <Button
                    variant="secondary"
                    className="px-2 py-1"
                    disabled={busy}
                    onClick={() => onPublish(v.id)}
                    aria-label={`Publish version ${v.version}`}
                  >
                    Publish
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
