import { useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

/** Marks a history entry the map pushed, so closing can go back instead of adding one. */
const OPENED_FROM_MAP = 'seatViewOpenedFromMap';

/**
 * The open seat view lives in the URL as `?view=B7` (docs/05 §8): shareable, and the back
 * button closes it. Opening pushes a history entry; moving to another seat replaces it, so
 * one back press always returns to the map.
 */
export function useSeatViewParam() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const label = params.get('view');

  const go = useCallback(
    (next: string | null, replace: boolean, state: unknown) => {
      const search = new URLSearchParams(params);
      if (next) search.set('view', next);
      else search.delete('view');
      const query = search.toString();
      void navigate(
        { pathname: location.pathname, search: query ? `?${query}` : '' },
        { replace, state, preventScrollReset: true },
      );
    },
    [params, location.pathname, navigate],
  );

  const open = useCallback(
    (seatLabel: string) => go(seatLabel, false, { [OPENED_FROM_MAP]: true }),
    [go],
  );
  const change = useCallback(
    (seatLabel: string) => go(seatLabel, true, location.state),
    [go, location.state],
  );
  const close = useCallback(() => {
    const state = location.state as Record<string, unknown> | null;
    if (state?.[OPENED_FROM_MAP]) void navigate(-1);
    else go(null, true, null);
  }, [go, location.state, navigate]);

  return { label, open, change, close };
}
