import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdminShowListItem, BulkShowPricesRequest } from '@theatre-buddy/contracts';
import { ApiError } from '../../../../api/client';
import { formatDateTime } from '../../../../lib/format';
import { adminShowKeys, closeSales, openSales, setBulkPrices } from '../api';
import type { BulkOutcome } from '../model';

const message = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong.';

/**
 * Runs one per-show action on every selected show, one after another, and collects each
 * failure (a show that cannot open sales must not stop the others).
 */
export async function runForEach(
  shows: AdminShowListItem[],
  action: (showId: string) => Promise<unknown>,
): Promise<BulkOutcome> {
  const outcome: BulkOutcome = { succeeded: 0, failures: [] };
  for (const show of shows) {
    try {
      await action(show.id);
      outcome.succeeded += 1;
    } catch (error) {
      outcome.failures.push({
        showId: show.id,
        label: `${show.event.title}, ${formatDateTime(show.startsAt, show.venue.timezone)}`,
        message: message(error),
      });
    }
  }
  return outcome;
}

/** Bulk open sales, close sales and price edits; refreshes the lists afterwards. */
export function useBulkActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminShowKeys.allLists });
  const sales = useMutation({
    mutationFn: ({ shows, open }: { shows: AdminShowListItem[]; open: boolean }) =>
      runForEach(shows, open ? openSales : closeSales),
    onSettled: refresh,
  });
  const prices = useMutation({
    mutationFn: (body: BulkShowPricesRequest) => setBulkPrices(body),
    onSuccess: refresh,
  });
  return { sales, prices };
}
