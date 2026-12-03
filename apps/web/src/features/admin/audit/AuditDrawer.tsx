import { useQuery } from '@tanstack/react-query';
import type { AuditDetail } from '@theatre-buddy/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '../../../design-system/Button';
import { Skeleton } from '../../../design-system/Skeleton';
import { QueryError } from '../../../design-system/States';
import { DataTable, formatInstant, headCell } from '../users/PeopleUi';
import { auditKeys, fetchAuditEntry } from './api';
import { diffJson, formatValue, type DiffKind } from './diff';

const KIND_LABEL: Record<DiffKind, string> = {
  added: 'Added',
  removed: 'Removed',
  changed: 'Changed',
  unchanged: 'Same',
};
const KIND_ROW: Record<DiffKind, string> = {
  added: 'bg-success/10',
  removed: 'bg-danger/10',
  changed: 'bg-aisle/10',
  unchanged: '',
};

/** Where an entity can be opened in the admin, when it has a page there. */
function entityHref(entry: AuditDetail): string | null {
  if (entry.entityType === 'user') return `/admin/users/${entry.entityId}`;
  return null;
}

function DiffView({ entry }: { entry: AuditDetail }) {
  const [showSame, setShowSame] = useState(false);
  const rows = diffJson(entry.before, entry.after);
  const visible = showSame ? rows : rows.filter((r) => r.kind !== 'unchanged');
  const same = rows.length - rows.filter((r) => r.kind !== 'unchanged').length;
  if (rows.length === 0) {
    return <p className="text-sm text-projector-muted">This entry recorded no data.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <DataTable caption="Changes: field, before and after">
        <thead>
          <tr>
            <th scope="col" className={headCell}>
              Field
            </th>
            <th scope="col" className={headCell}>
              Before
            </th>
            <th scope="col" className={headCell}>
              After
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => (
            <tr key={row.path} className={KIND_ROW[row.kind]}>
              <th scope="row" className="px-3 py-2.5 text-left font-mono text-xs font-normal">
                {row.path}
                <span className="block font-sans text-projector-muted">{KIND_LABEL[row.kind]}</span>
              </th>
              <td
                className={`break-all font-mono text-xs ${row.kind === 'added' ? 'text-projector-muted' : ''}`}
              >
                {row.kind === 'added' ? '—' : formatValue(row.before)}
              </td>
              <td className="break-all font-mono text-xs">
                {row.kind === 'removed' ? '—' : formatValue(row.after)}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
      {same > 0 && (
        <button
          type="button"
          className="self-start text-sm text-signal-text underline-offset-2 hover:underline"
          onClick={() => setShowSame((v) => !v)}
          aria-expanded={showSame}
        >
          {showSame
            ? 'Hide unchanged fields'
            : `Show ${same} unchanged field${same === 1 ? '' : 's'}`}
        </button>
      )}
    </div>
  );
}

/**
 * Side panel with one audit entry: who, what, when, and the before/after diff. A modal
 * dialog: focus moves in on open, Escape or the backdrop closes it, and focus returns to
 * the row's button (the page does that via `onClose`).
 */
export function AuditDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const entry = useQuery({
    queryKey: auditKeys.entry(id),
    queryFn: ({ signal }) => fetchAuditEntry(id, { signal }),
  });

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const data = entry.data;
  const href = data ? entityHref(data) : null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div aria-hidden="true" className="absolute inset-0 bg-house-950/70" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex h-full w-full max-w-2xl flex-col gap-4 overflow-y-auto border-l border-house-600 bg-house-950 p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="font-display text-2xl font-bold">
            {data ? data.action : `Audit entry ${id}`}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className={buttonClasses('ghost')}
          >
            Close
          </button>
        </div>
        {entry.isPending ? (
          <div aria-label="Loading entry" className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : entry.isError ? (
          <QueryError error={entry.error} onRetry={() => void entry.refetch()} />
        ) : (
          <>
            <dl className="grid gap-3 rounded-lg bg-house-900 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-projector-muted">When</dt>
                <dd>{formatInstant(entry.data.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-projector-muted">By</dt>
                <dd>
                  {entry.data.actor
                    ? `${entry.data.actor.fullName} (${entry.data.actor.email})`
                    : entry.data.actorType === 'USER'
                      ? 'Deleted user'
                      : entry.data.actorType.toLowerCase()}
                </dd>
              </div>
              <div>
                <dt className="text-projector-muted">Entity</dt>
                <dd className="break-all">
                  {entry.data.entityType} ·{' '}
                  {href ? (
                    <Link to={href} className="font-mono text-signal-text hover:underline">
                      {entry.data.entityId}
                    </Link>
                  ) : (
                    <span className="font-mono">{entry.data.entityId}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-projector-muted">Request</dt>
                <dd className="break-all font-mono text-xs">
                  {entry.data.requestId ?? '—'}
                  {entry.data.ip && <span className="block">{entry.data.ip}</span>}
                </dd>
              </div>
            </dl>
            <section aria-label="Before and after" className="flex flex-col gap-2">
              <h3 className="font-semibold">Before and after</h3>
              <DiffView entry={entry.data} />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
