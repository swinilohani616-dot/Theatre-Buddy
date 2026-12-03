import { useState } from 'react';

/**
 * Cursor paging with "Previous": the API only returns the next cursor, so the cursors of
 * the pages already visited are kept on a stack. Changing the filters starts again.
 */
export function usePagedCursor(resetKey: string) {
  const [state, setState] = useState<{ key: string; stack: (string | null)[] }>({
    key: resetKey,
    stack: [null],
  });
  // Reset during render when the filters change (React's "adjust state on prop change").
  const current = state.key === resetKey ? state : { key: resetKey, stack: [null] };
  if (current !== state) setState(current);
  const cursor = current.stack.at(-1) ?? null;
  return {
    cursor,
    hasPrevious: current.stack.length > 1,
    next: (nextCursor: string) =>
      setState({ key: resetKey, stack: [...current.stack, nextCursor] }),
    previous: () => setState({ key: resetKey, stack: current.stack.slice(0, -1) }),
  };
}
