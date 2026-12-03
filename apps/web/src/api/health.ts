import { readinessSchema, type Readiness } from '@theatre-buddy/contracts';
import { apiRequest } from './client';

export const healthKeys = {
  readiness: ['health', 'readiness'] as const,
};

/** GET /health/ready. A 503 still carries a readiness body describing what is down. */
export function fetchReadiness(signal?: AbortSignal): Promise<Readiness> {
  return apiRequest('/health/ready', readinessSchema, {
    acceptStatuses: [503],
    ...(signal && { signal }),
  });
}
