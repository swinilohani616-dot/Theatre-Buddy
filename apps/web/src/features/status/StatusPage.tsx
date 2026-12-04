import type { DependencyCheck } from '@theatre-buddy/contracts';
import { ApiError } from '../../api/client';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { useReadiness } from './useReadiness';

const DEPENDENCY_NAMES: Record<string, string> = { database: 'Database' };

function CheckRow({ name, check }: { name: string; check: DependencyCheck }) {
  const up = check.status === 'up';
  return (
    <li className="flex items-center justify-between gap-4 border-b border-house-800 py-3 last:border-b-0">
      <span>{DEPENDENCY_NAMES[name] ?? name}</span>
      <span className={`tabular text-sm ${up ? 'text-success' : 'text-danger'}`}>
        {up ? `Up (${check.latencyMs ?? 0} ms)` : `Down${check.error ? `: ${check.error}` : ''}`}
      </span>
    </li>
  );
}

export function StatusPage() {
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useReadiness();

  return (
    <section className="mx-auto w-full max-w-2xl px-6 py-12">
      <title>Service status – Theatre Buddy</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">Service status</h1>
      <p className="mt-2 text-projector-muted">
        Whether the Theatre Buddy servers are reachable right now. Checked every 30 seconds.
      </p>

      <div className="mt-8 space-y-6">
        {isPending ? (
          <div aria-label="Checking service status" className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : error ? (
          <InlineAlert
            tone="danger"
            title="Can't reach the Theatre Buddy API"
            action={
              <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                {isFetching ? 'Checking…' : 'Check again'}
              </Button>
            }
          >
            <p>
              {error instanceof ApiError && error.code === 'NETWORK_ERROR'
                ? 'The API server did not respond. If you are running Theatre Buddy locally, start it with pnpm dev.'
                : error.message}
            </p>
            {error instanceof ApiError && error.requestId && (
              <p className="mt-1">Reference: {error.requestId}</p>
            )}
          </InlineAlert>
        ) : (
          <>
            {data.status === 'ok' ? (
              <InlineAlert tone="success" title="All systems are working" />
            ) : (
              <InlineAlert tone="danger" title="Theatre Buddy is having problems">
                Some services are down, so pages may fail to load. This usually resolves within a
                few minutes.
              </InlineAlert>
            )}
            <ul className="rounded-lg bg-house-900 px-4">
              {Object.entries(data.checks).map(([name, check]) => (
                <CheckRow key={name} name={name} check={check} />
              ))}
            </ul>
            <p className="tabular text-sm text-projector-muted">
              Last checked at {new Date(dataUpdatedAt).toLocaleTimeString()}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
