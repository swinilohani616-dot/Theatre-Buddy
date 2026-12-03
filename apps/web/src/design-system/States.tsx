import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { Button } from './Button';
import { InlineAlert } from './InlineAlert';

/** An empty result is an invitation to act (docs/11 §9). */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-paper/60 px-6 py-12 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children && <div className="mt-2 text-sm text-ink-muted">{children}</div>}
    </div>
  );
}

/** Errors a retry cannot fix: the answer will be the same until something else changes. */
function isPermanent(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.code === 'FORBIDDEN');
}

/**
 * Explains a failed query. Offers a retry, except for "you don't have access" (403), where
 * retrying cannot help.
 */
export function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const forbidden = isPermanent(error);
  const message =
    error instanceof ApiError && error.code === 'NETWORK_ERROR'
      ? 'Check your connection and try again.'
      : error instanceof ApiError
        ? error.message
        : 'Something went wrong while loading this.';
  return (
    <InlineAlert
      tone="danger"
      title={forbidden ? "You don't have access to this" : "This couldn't be loaded"}
      action={
        forbidden ? undefined : (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    >
      {message}
      {error instanceof ApiError && error.requestId && (
        <span className="block">Reference: {error.requestId}</span>
      )}
    </InlineAlert>
  );
}
