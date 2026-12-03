import {
  createHallSchema,
  createSeatCategorySchema,
  createVenueSchema,
  minorUnitDigits,
  updateVenueSchema,
  type AdminVenueDetail,
  type Amenity,
  type CreateVenueRequest,
  type UpdateVenueRequest,
  type VenueType,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import type { VenueStatus } from './api';

/**
 * Theatre form model. Inputs hold text as typed; amounts are shown in the units people use
 * (tax in %, fee in rupees, hold time in minutes) and converted to the API's units here.
 * Input names equal API field paths, so client and server errors land on the same input.
 */
export interface VenueFormValues {
  cityId: string;
  name: string;
  venueType: VenueType;
  status: VenueStatus;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  currency: string;
  timezone: string;
  /** Percent, e.g. "18". */
  taxRateBps: string;
  /** Major units, e.g. "30.00". */
  convenienceFeeMinor: string;
  /** Minutes. */
  holdTtlSeconds: string;
  amenities: Amenity[];
  description: string;
}

export type FormErrors = Record<string, string>;

export const EMPTY_VENUE: VenueFormValues = {
  cityId: '',
  name: '',
  venueType: 'CINEMA',
  status: 'DRAFT',
  addressLine1: '',
  addressLine2: '',
  postalCode: '',
  currency: 'INR',
  timezone: '',
  taxRateBps: '18',
  convenienceFeeMinor: '0',
  holdTtlSeconds: '8',
  amenities: [],
  description: '',
};

const trimDecimals = (value: number) => String(Math.round(value * 100) / 100);

export function venueFormValues(venue: AdminVenueDetail): VenueFormValues {
  const digits = minorUnitDigits(venue.currency);
  return {
    cityId: venue.city.id,
    name: venue.name,
    venueType: venue.venueType,
    status: venue.status,
    addressLine1: venue.addressLine1,
    addressLine2: venue.addressLine2 ?? '',
    postalCode: venue.postalCode,
    currency: venue.currency,
    timezone: venue.timezone,
    taxRateBps: trimDecimals(venue.taxRateBps / 100),
    convenienceFeeMinor: trimDecimals(venue.convenienceFeeMinor / 10 ** digits),
    holdTtlSeconds: trimDecimals(venue.holdTtlSeconds / 60),
    amenities: venue.amenities,
    description: venue.description ?? '',
  };
}

/** Parses a number field; NaN for empty or invalid text (reported as a field error). */
const num = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

/** The request body before schema validation, in API units. */
function draftBody(values: VenueFormValues) {
  const digits = minorUnitDigits(values.currency.trim().toUpperCase() || 'INR');
  return {
    name: values.name,
    venueType: values.venueType,
    status: values.status,
    addressLine1: values.addressLine1,
    ...(values.addressLine2.trim() && { addressLine2: values.addressLine2 }),
    postalCode: values.postalCode,
    currency: values.currency.trim().toUpperCase(),
    ...(values.timezone.trim() && { timezone: values.timezone.trim() }),
    taxRateBps: Math.round(num(values.taxRateBps) * 100),
    convenienceFeeMinor: Math.round(num(values.convenienceFeeMinor) * 10 ** digits),
    holdTtlSeconds: Math.round(num(values.holdTtlSeconds) * 60),
    amenities: values.amenities,
    ...(values.description.trim() && { description: values.description }),
  };
}

/** Friendlier messages for the fields shown in other units. */
const UNIT_MESSAGES: Record<string, string> = {
  taxRateBps: 'Enter a tax rate between 0 and 100 %',
  convenienceFeeMinor: 'Enter a fee of 0 or more',
  holdTtlSeconds: 'Enter 2 to 30 minutes',
};

export function formErrors(error: z.ZodError): FormErrors {
  const errors: FormErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || 'form';
    errors[path] ??= UNIT_MESSAGES[path] ?? issue.message;
  }
  return errors;
}

type Parsed<T> = { ok: true; body: T } | { ok: false; errors: FormErrors };

function parse<S extends z.ZodType>(schema: S, input: unknown): Parsed<z.infer<S>> {
  const result = schema.safeParse(input);
  return result.success
    ? { ok: true, body: result.data }
    : { ok: false, errors: formErrors(result.error) };
}

export const toCreateVenue = (values: VenueFormValues): Parsed<CreateVenueRequest> =>
  parse(createVenueSchema, { ...draftBody(values), cityId: values.cityId });

/** Updates also send empty optional text, so it can be cleared. */
export const toUpdateVenue = (values: VenueFormValues): Parsed<UpdateVenueRequest> =>
  parse(updateVenueSchema, {
    ...draftBody(values),
    addressLine2: values.addressLine2,
    description: values.description,
  });

export const toHallBody = (input: { name: string; formats: string[] }) =>
  parse(createHallSchema, input);

export const toCategoryBody = (input: {
  code: string;
  name: string;
  colorHex: string;
  sortOrder: string;
}) => parse(createSeatCategorySchema, { ...input, sortOrder: num(input.sortOrder) });

/**
 * Server field errors for fields the form does not show. The URL name (slug) is derived from
 * the theatre's name and city, so a taken slug is reported on the name.
 */
export function venueServerFields(fields: FormErrors): FormErrors {
  const { slug, ...rest } = fields;
  return slug ? { ...rest, name: rest.name ?? 'Another theatre already uses this name' } : rest;
}
