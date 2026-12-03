import {
  createCouponSchema,
  formatMoney,
  type AdminCoupon,
  type CouponDiscountInput,
  type CreateCouponRequest,
} from '@theatre-buddy/contracts';

/**
 * The coupon form works in what admins type (rupees, percent, local date-times) and converts
 * to the API's units (paise, basis points, ISO instants). Validation is the shared
 * `createCouponSchema`, the same one the API applies, which mirrors the pricing rules.
 * Amounts assume INR (two decimal places), the currency of every theatre today.
 */

export interface CouponFormValues {
  code: string;
  description: string;
  type: 'PERCENT' | 'FLAT';
  /** Percent, e.g. "12.5". */
  percent: string;
  /** Rupees, e.g. "150"; empty for no cap. */
  cap: string;
  /** Rupees. */
  amount: string;
  /** Rupees; empty for none. */
  minOrder: string;
  /** `datetime-local` values in the admin's time zone; empty for open-ended. */
  validFrom: string;
  validUntil: string;
  usageLimitTotal: string;
  usageLimitPerUser: string;
  venueId: string;
  eventId: string;
}

export type CouponFormField = keyof CouponFormValues;
export type CouponFormErrors = Partial<Record<CouponFormField, string>>;

export const EMPTY_COUPON_FORM: CouponFormValues = {
  code: '',
  description: '',
  type: 'PERCENT',
  percent: '',
  cap: '',
  amount: '',
  minOrder: '',
  validFrom: '',
  validUntil: '',
  usageLimitTotal: '',
  usageLimitPerUser: '',
  venueId: '',
  eventId: '',
};

const DECIMAL = /^\d+(\.\d{1,2})?$/;

/** "150.5" → 15050. NaN when not a number with at most two decimals. */
export function toMinor(text: string): number {
  const value = text.trim();
  if (!DECIMAL.test(value)) return Number.NaN;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function fromMinor(minor: number | null): string {
  if (minor === null) return '';
  const whole = Math.floor(minor / 100);
  const fraction = minor % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}

/** `datetime-local` ("2026-12-10T18:30", local time) ↔ ISO instant. */
export function localToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'invalid' : date.toISOString();
}

export function isoToLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const optionalMinor = (text: string) => (text.trim() === '' ? null : toMinor(text));
const optionalCount = (text: string) => (text.trim() === '' ? null : Number(text.trim()));

/** Maps schema / API field paths to form fields. */
const PATH_TO_FIELD: Record<string, CouponFormField> = {
  code: 'code',
  description: 'description',
  'discount.percentBps': 'percent',
  'discount.maxDiscountMinor': 'cap',
  'discount.amountMinor': 'amount',
  minOrderMinor: 'minOrder',
  validFrom: 'validFrom',
  validUntil: 'validUntil',
  usageLimitTotal: 'usageLimitTotal',
  usageLimitPerUser: 'usageLimitPerUser',
  venueId: 'venueId',
  eventId: 'eventId',
};

export function fieldForPath(path: string): CouponFormField | undefined {
  return PATH_TO_FIELD[path];
}

/** Admin-friendly wording for the units the form uses. */
const FRIENDLY: Partial<Record<CouponFormField, string>> = {
  percent: 'Enter a percentage from 0.01 to 100 (two decimals at most)',
  cap: 'Enter an amount in rupees above zero, or leave empty',
  amount: 'Enter an amount in rupees above zero',
  minOrder: 'Enter an amount in rupees, or leave empty',
  usageLimitTotal: 'Enter a whole number of at least 1, or leave empty',
  usageLimitPerUser: 'Enter a whole number of at least 1, or leave empty',
};

export function formToRequest(
  form: CouponFormValues,
): { ok: true; request: CreateCouponRequest } | { ok: false; errors: CouponFormErrors } {
  const discount: CouponDiscountInput =
    form.type === 'PERCENT'
      ? {
          type: 'PERCENT',
          percentBps: DECIMAL.test(form.percent.trim())
            ? Math.round(Number(form.percent.trim()) * 100)
            : Number.NaN,
          maxDiscountMinor: optionalMinor(form.cap),
        }
      : { type: 'FLAT', amountMinor: toMinor(form.amount) };
  const raw = {
    code: form.code,
    description: form.description.trim() || null,
    discount,
    minOrderMinor: optionalMinor(form.minOrder),
    validFrom: localToIso(form.validFrom),
    validUntil: localToIso(form.validUntil),
    usageLimitTotal: optionalCount(form.usageLimitTotal),
    usageLimitPerUser: optionalCount(form.usageLimitPerUser),
    venueId: form.venueId || null,
    eventId: form.eventId || null,
  };
  const parsed = createCouponSchema.safeParse(raw);
  if (parsed.success) return { ok: true, request: parsed.data };
  const errors: CouponFormErrors = {};
  for (const issue of parsed.error.issues) {
    const field = fieldForPath(issue.path.join('.'));
    if (field && !errors[field]) errors[field] = FRIENDLY[field] ?? issue.message;
  }
  if (Object.keys(errors).length === 0) errors.code = 'Check the form and try again';
  return { ok: false, errors };
}

export function couponToForm(coupon: AdminCoupon): CouponFormValues {
  return {
    code: coupon.code,
    description: coupon.description ?? '',
    type: coupon.discount.type,
    percent: coupon.discount.type === 'PERCENT' ? String(coupon.discount.percentBps / 100) : '',
    cap: coupon.discount.type === 'PERCENT' ? fromMinor(coupon.discount.maxDiscountMinor) : '',
    amount: coupon.discount.type === 'FLAT' ? fromMinor(coupon.discount.amountMinor) : '',
    minOrder: fromMinor(coupon.minOrderMinor),
    validFrom: isoToLocal(coupon.validFrom),
    validUntil: isoToLocal(coupon.validUntil),
    usageLimitTotal: coupon.usageLimitTotal === null ? '' : String(coupon.usageLimitTotal),
    usageLimitPerUser: coupon.usageLimitPerUser === null ? '' : String(coupon.usageLimitPerUser),
    venueId: coupon.venue?.id ?? '',
    eventId: coupon.event?.id ?? '',
  };
}

const inr = (amountMinor: number) => formatMoney({ amountMinor, currency: 'INR' });

/** "20% off, up to ₹50" or "₹100 off". */
export function describeDiscount(discount: CouponDiscountInput): string {
  if (discount.type === 'FLAT') return `${inr(discount.amountMinor)} off`;
  const percent = `${discount.percentBps / 100}% off`;
  return discount.maxDiscountMinor === null
    ? percent
    : `${percent}, up to ${inr(discount.maxDiscountMinor)}`;
}

export const formatInr = inr;
