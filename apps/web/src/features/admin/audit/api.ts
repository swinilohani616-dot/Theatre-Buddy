import { auditDetailSchema, auditFacetsSchema, auditPageSchema } from '@theatre-buddy/contracts';
import { apiRequest } from '../../../api/client';
import { queryString } from '../users/api';

/** Audit log read API (docs/04 §11 `GET /admin/audit-logs`). */

type Signal = { signal?: AbortSignal };
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});

export interface AuditFilters {
  actor?: string | undefined;
  action?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  venueId?: string | undefined;
  /** Calendar days (YYYY-MM-DD) in the viewer's time zone, inclusive. */
  fromDate?: string | undefined;
  toDate?: string | undefined;
}

export const AUDIT_PAGE_SIZE = 25;

export const auditKeys = {
  list: (filters: AuditFilters, cursor: string | null) =>
    ['admin', 'audit', filters, cursor] as const,
  entry: (id: string) => ['admin', 'audit-entry', id] as const,
  facets: ['admin', 'audit-facets'] as const,
};

/** Start of a local calendar day as an ISO instant; `nextDay` gives the exclusive end. */
export function dayStart(date: string, nextDay = false): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d! + (nextDay ? 1 : 0)).toISOString();
}

export function auditQuery(filters: AuditFilters, cursor: string | null): string {
  return queryString({
    actor: filters.actor,
    action: filters.action,
    entityType: filters.entityType,
    entityId: filters.entityId,
    venueId: filters.venueId,
    from: filters.fromDate ? dayStart(filters.fromDate) : undefined,
    to: filters.toDate ? dayStart(filters.toDate, true) : undefined,
    cursor,
    limit: AUDIT_PAGE_SIZE,
  });
}

export const fetchAuditPage = (
  filters: AuditFilters,
  cursor: string | null,
  options: Signal = {},
) =>
  apiRequest(
    `/api/v1/admin/audit-logs${auditQuery(filters, cursor)}`,
    auditPageSchema,
    withSignal(options),
  );

export const fetchAuditEntry = (id: string, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/audit-logs/${encodeURIComponent(id)}`,
    auditDetailSchema,
    withSignal(options),
  );

export const fetchAuditFacets = (options: Signal = {}) =>
  apiRequest('/api/v1/admin/audit-logs/facets', auditFacetsSchema, withSignal(options));
