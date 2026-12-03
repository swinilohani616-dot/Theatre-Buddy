import type { z } from 'zod';
import { ApiError } from '../api/client';

export type FieldErrors = Record<string, string>;

/** First message per field from a failed Zod parse (client-side validation). */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const result: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.');
    result[path] ??= issue.message;
  }
  return result;
}

/** Splits a server error into per-field messages and a general message. */
export function serverErrors(error: unknown): { fields: FieldErrors; message: string | null } {
  if (!(error instanceof ApiError)) {
    return { fields: {}, message: 'Something went wrong. Try again.' };
  }
  const fields: FieldErrors = {};
  for (const field of error.fields) fields[field.path] ??= field.message;
  return { fields, message: Object.keys(fields).length > 0 ? null : error.message };
}

/** A text field's trimmed value from FormData ('' for missing fields or file inputs). */
export function formText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}
