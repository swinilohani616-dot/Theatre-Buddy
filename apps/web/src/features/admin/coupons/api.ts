import {
  adminCouponPageSchema,
  adminCouponSchema,
  type CouponStatus,
  type CreateCouponRequest,
  type UpdateCouponRequest,
} from '@theatre-buddy/contracts';
import { apiRequest } from '../../../api/client';
import { queryString } from '../users/api';

/** Coupon administration API (docs/04 §11 `CRUD /admin/coupons`). */

type Signal = { signal?: AbortSignal };
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});

export interface CouponFilters {
  q?: string | undefined;
  status?: CouponStatus | undefined;
}

export const COUPONS_PAGE_SIZE = 25;

export const couponKeys = {
  all: ['admin', 'coupons'] as const,
  list: (filters: CouponFilters, cursor: string | null) =>
    ['admin', 'coupons', filters, cursor] as const,
};

export const fetchCoupons = (filters: CouponFilters, cursor: string | null, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/coupons${queryString({ ...filters, cursor, limit: COUPONS_PAGE_SIZE })}`,
    adminCouponPageSchema,
    withSignal(options),
  );

export const createCoupon = (input: CreateCouponRequest) =>
  apiRequest('/api/v1/admin/coupons', adminCouponSchema, { method: 'POST', body: input });

export const updateCoupon = (id: string, input: UpdateCouponRequest) =>
  apiRequest(`/api/v1/admin/coupons/${encodeURIComponent(id)}`, adminCouponSchema, {
    method: 'PATCH',
    body: input,
  });
