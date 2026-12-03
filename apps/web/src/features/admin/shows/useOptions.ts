import { useQuery } from '@tanstack/react-query';
import { adminShowKeys, fetchOperationsOptions } from './api';

/** Theatres (with halls and categories) and films the signed-in operator may work with. */
export function useOperationsOptions() {
  return useQuery({
    queryKey: adminShowKeys.options,
    queryFn: ({ signal }) => fetchOperationsOptions({ signal }),
    staleTime: 60_000,
  });
}
