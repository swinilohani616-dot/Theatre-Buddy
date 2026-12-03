import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CancelShowRequestInput } from '@theatre-buddy/contracts';
import {
  adminShowKeys,
  cancelShow,
  closeSales,
  fetchAdminShow,
  openSales,
  setShowPrices,
} from '../api';

/** While a cancellation's mass refund runs, its progress is polled this often. */
export const CANCELLATION_POLL_MS = 2_000;

/** One show for the admin detail page, and the actions on it. */
export function useShowDetail(showId: string) {
  const queryClient = useQueryClient();
  const key = adminShowKeys.detail(showId);
  const show = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchAdminShow(showId, { signal }),
    refetchInterval: (query) =>
      query.state.data?.cancellation?.status === 'IN_PROGRESS' ? CANCELLATION_POLL_MS : false,
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: adminShowKeys.allLists });
  };

  const open = useMutation({ mutationFn: () => openSales(showId), onSuccess: refresh });
  const close = useMutation({ mutationFn: () => closeSales(showId), onSuccess: refresh });
  const prices = useMutation({
    mutationFn: (list: { categoryId: string; amountMinor: number }[]) =>
      setShowPrices(showId, { prices: list }),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: (body: CancelShowRequestInput) => cancelShow(showId, body),
    onSuccess: async (response) => {
      // Show the progress at once; polling keeps it current.
      queryClient.setQueryData(key, (current: typeof show.data) =>
        current
          ? { ...current, status: response.status, cancellation: response.cancellation }
          : current,
      );
      await refresh();
    },
  });
  return { show, open, close, prices, cancel };
}
