import { adminOverviewSchema } from '@theatre-buddy/contracts';
import { apiRequest } from '../../../api/client';

/** Admin overview (Phase 8A): today's shows, occupancy and sales, scoped by the API. */
export const overviewKey = ['admin', 'overview'] as const;

export const fetchOverview = ({ signal }: { signal?: AbortSignal } = {}) =>
  apiRequest('/api/v1/admin/overview', adminOverviewSchema, signal ? { signal } : {});
