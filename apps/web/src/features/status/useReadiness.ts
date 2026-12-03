import { useQuery } from '@tanstack/react-query';
import { fetchReadiness, healthKeys } from '../../api/health';

/** Polls API readiness. Shared by the footer indicator and the status page (one request). */
export function useReadiness() {
  return useQuery({
    queryKey: healthKeys.readiness,
    queryFn: ({ signal }) => fetchReadiness(signal),
    refetchInterval: 30_000,
  });
}
