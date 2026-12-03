import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { Button } from './Button';
import { InlineAlert } from './InlineAlert';

/** An empty result is an invitation to act (docs/11 §9). */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-house-600 px-6 py-12 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-2 text-sm text-projector-muted">{children}</div>}
    </div>
  );
}

/** Explains a failed query and offers a retry. */
export function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message =
    error instanceof ApiError && error.code === 'NETWORK_ERROR'
      ? 'Check your connection and try again.'
      : error instanceof ApiError
        ? error.message
        : 'Something went wrong while loading this.';
  return (
    <InlineAlert
      tone="danger"
      title="This couldn't be loaded"
      action={
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      {message}
      {error instanceof ApiError && error.requestId && (
        <span className="block">Reference: {error.requestId}</span>
      )}
    </InlineAlert>
  );
}
