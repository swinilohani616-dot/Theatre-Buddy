import {
  adminOperationsOptionsSchema,
  adminShowDetailSchema,
  adminShowPageSchema,
  bulkShowPricesResponseSchema,
  cancelShowResponseSchema,
  createdSchema,
  scheduleShowsResponseSchema,
  schedulePreviewResponseSchema,
  seatBlockResultSchema,
  seatMapSchema,
  showOccupancySchema,
  showStatusResponseSchema,
  type AdminShowsQueryInput,
  type BlockSeatsRequest,
  type BulkShowPricesRequest,
  type CancelShowRequestInput,
  type ScheduleShowsRequestInput,
  type SetShowPricesRequest,
} from '@theatre-buddy/contracts';
import { apiRequest } from '../../../api/client';

/** Admin show operations (docs/04 §11, Phase 8B). */

type Signal = { signal?: AbortSignal };
const enc = encodeURIComponent;
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});
const BASE = '/api/v1/admin';

export const adminShowKeys = {
  options: ['admin', 'operations-options'] as const,
  list: (query: AdminShowsQueryInput) => ['admin', 'shows', query] as const,
  allLists: ['admin', 'shows'] as const,
  detail: (showId: string) => ['admin', 'show', showId] as const,
  occupancy: (showId: string, version: number | undefined) =>
    ['admin', 'show', showId, 'occupancy', version] as const,
};

/** Query string from defined, non-empty values only. */
export function toSearch(query: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string' || typeof value === 'number') {
      if (value !== '') params.set(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const fetchOperationsOptions = (options: Signal = {}) =>
  apiRequest(`${BASE}/operations/options`, adminOperationsOptionsSchema, withSignal(options));

export const fetchAdminShows = (query: AdminShowsQueryInput, options: Signal = {}) =>
  apiRequest(`${BASE}/shows${toSearch(query)}`, adminShowPageSchema, withSignal(options));

export const fetchAdminShow = (showId: string, options: Signal = {}) =>
  apiRequest(`${BASE}/shows/${enc(showId)}`, adminShowDetailSchema, withSignal(options));

export const previewSchedule = (body: ScheduleShowsRequestInput) =>
  apiRequest(`${BASE}/shows/schedule/preview`, schedulePreviewResponseSchema, {
    method: 'POST',
    body,
  });

export const createSchedule = (body: ScheduleShowsRequestInput) =>
  apiRequest(`${BASE}/shows/schedule`, scheduleShowsResponseSchema, { method: 'POST', body });

export const setBulkPrices = (body: BulkShowPricesRequest) =>
  apiRequest(`${BASE}/shows/prices`, bulkShowPricesResponseSchema, { method: 'PUT', body });

export const setShowPrices = (showId: string, body: SetShowPricesRequest) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/prices`, createdSchema, { method: 'PUT', body });

export const openSales = (showId: string) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/open-sales`, createdSchema, { method: 'POST' });

export const closeSales = (showId: string) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/close-sales`, showStatusResponseSchema, {
    method: 'POST',
  });

export const cancelShow = (showId: string, body: CancelShowRequestInput) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/cancel`, cancelShowResponseSchema, {
    method: 'POST',
    body,
  });

export const fetchAdminSeatMap = (showId: string, options: Signal = {}) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/seat-map`, seatMapSchema, withSignal(options));

export const fetchOccupancy = (showId: string, options: Signal = {}) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/occupancy`, showOccupancySchema, withSignal(options));

export const blockSeats = (showId: string, body: BlockSeatsRequest) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/seats/block`, seatBlockResultSchema, {
    method: 'POST',
    body,
  });

export const unblockSeats = (showId: string, seatIds: string[]) =>
  apiRequest(`${BASE}/shows/${enc(showId)}/seats/unblock`, seatBlockResultSchema, {
    method: 'POST',
    body: { seatIds },
  });
