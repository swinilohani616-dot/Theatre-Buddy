import {
  layoutIssueSchema,
  layoutSpecSchema,
  type LayoutIssueDto,
  type LayoutSpec,
} from '@theatre-buddy/contracts';
import { generateLayout, validateLayout } from '@theatre-buddy/venue-geometry';
import { z } from 'zod';
import { ApiError } from '../../../../api/client';

/**
 * Validation for the layout editor, in two layers that mirror the server:
 * 1. the contract (`layoutSpecSchema`): field-level problems, shown next to the input whose
 *    path they carry (`sections.0.rows.2.blocks.1.seats`);
 * 2. geometry (`validateLayout` from venue-geometry) plus the theatre's seat categories:
 *    hall-level issues, listed in the validation report and pinned to the rows involved.
 * Server errors are mapped onto the same two shapes, so the UI shows them the same way.
 */

/** Field path (dot notation, relative to the spec) → first message. */
export type FieldErrors = Record<string, string>;

export interface EditorReport {
  /** The parsed spec when the contract accepts it (geometry may still have issues). */
  spec: LayoutSpec | null;
  fieldErrors: FieldErrors;
  issues: LayoutIssueDto[];
  /** Row-level hints: `sections.0.rows.2` → message, derived from issue seat labels. */
  rowErrors: FieldErrors;
  seatCount: number;
  sellableSeatCount: number;
  wheelchairSpaces: number;
}

/** Plain-language messages for Zod issues; the defaults read like compiler errors. */
export function friendlyMessage(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.expected === 'number' ? 'Enter a number' : 'This value is missing';
    case 'too_small':
      if (issue.origin === 'array') {
        return issue.minimum === 1 ? 'Add at least one' : `Add at least ${String(issue.minimum)}`;
      }
      return `Must be at least ${String(issue.minimum)}`;
    case 'too_big':
      if (issue.origin === 'array') return `No more than ${String(issue.maximum)} allowed`;
      return `Must be at most ${String(issue.maximum)}`;
    case 'invalid_format':
      return issue.message.includes('Row labels')
        ? issue.message
        : 'Use capital letters, digits and underscores, starting with a letter';
    default:
      return issue.message;
  }
}

export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    fields[issue.path.join('.')] ??= friendlyMessage(issue);
  }
  return fields;
}

/** "F12" → "F"; "AA3" → "AA". */
export const rowOfSeatLabel = (label: string) => label.replace(/\d+$/, '');

/** Pins each issue to the rows of the seats it names, as `sections.i.rows.j` keys. */
export function rowErrorsFor(spec: LayoutSpec, issues: LayoutIssueDto[]): FieldErrors {
  const rowPath = new Map<string, string>();
  spec.sections.forEach((section, i) =>
    section.rows.forEach((row, j) => rowPath.set(row.label, `sections.${i}.rows.${j}`)),
  );
  const errors: FieldErrors = {};
  for (const issue of issues) {
    for (const seat of issue.seats) {
      const path = rowPath.get(rowOfSeatLabel(seat));
      if (path) errors[path] ??= issue.message;
    }
  }
  return errors;
}

/**
 * Everything the editor shows about the current spec. Runs on every edit (deferred), so it
 * must stay fast: generation and validation are O(n log n) in seats.
 */
export function checkLayout(input: unknown, categoryCodes: readonly string[]): EditorReport {
  const parsed = layoutSpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      spec: null,
      fieldErrors: zodFieldErrors(parsed.error),
      issues: [],
      rowErrors: {},
      seatCount: 0,
      sellableSeatCount: 0,
      wheelchairSpaces: 0,
    };
  }
  const spec = parsed.data;
  const generated = generateLayout(spec);
  const issues: LayoutIssueDto[] = validateLayout(generated, spec);
  const known = new Set(categoryCodes);
  const unknown = [...new Set(generated.seats.map((s) => s.category))].filter((c) => !known.has(c));
  if (unknown.length) {
    issues.push({
      code: 'UNKNOWN_CATEGORY',
      message: `Unknown seat categories for this theatre: ${unknown.join(', ')}`,
      seats: [],
    });
  }
  return {
    spec,
    fieldErrors: {},
    issues,
    rowErrors: rowErrorsFor(spec, issues),
    seatCount: generated.seats.length,
    sellableSeatCount: generated.seats.filter((s) => s.sellable).length,
    wheelchairSpaces: generated.seats.filter((s) => s.seatType === 'WHEELCHAIR_SPACE').length,
  };
}

/** A server error from saving, publishing or checking a layout, in the editor's shapes. */
export interface ServerLayoutErrors {
  fieldErrors: FieldErrors;
  issues: LayoutIssueDto[];
  message: string | null;
}

export function serverLayoutErrors(error: unknown): ServerLayoutErrors {
  if (!(error instanceof ApiError)) {
    return { fieldErrors: {}, issues: [], message: 'Something went wrong. Try again.' };
  }
  if (error.code === 'VALIDATION_FAILED') {
    const fieldErrors: FieldErrors = {};
    for (const field of error.fields) {
      // The API validates the body `{ spec }`: drop the prefix to get editor paths.
      fieldErrors[field.path.replace(/^spec\.?/, '')] ??= field.message;
    }
    return { fieldErrors, issues: [], message: error.message };
  }
  if (error.code === 'LAYOUT_INVALID') {
    const issues = z.array(layoutIssueSchema).safeParse(error.meta.issues);
    return {
      fieldErrors: {},
      issues: issues.success ? issues.data : [],
      message: error.message,
    };
  }
  return { fieldErrors: {}, issues: [], message: error.message };
}

/** "sections.0.rows.2.blocks.1.seats" → "Section 1 › Row 3 › Block 2 › Seats". */
export function describePath(path: string, spec?: LayoutSpec | null): string {
  if (path === '') return 'Layout';
  const parts = path.split('.');
  const words: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const next = parts[i + 1];
    const index = next !== undefined && /^\d+$/.test(next) ? Number(next) : null;
    if (part === 'sections' && index !== null) {
      const section = spec?.sections[index];
      words.push(section ? `Section ${section.name}` : `Section ${index + 1}`);
      i++;
    } else if (part === 'rows' && index !== null) {
      const sectionIndex = Number(parts[i - 1]);
      const row = spec?.sections[sectionIndex]?.rows[index];
      words.push(row ? `Row ${row.label}` : `Row ${index + 1}`);
      i++;
    } else if (part === 'blocks' && index !== null) {
      words.push(`Block ${index + 1}`);
      i++;
    } else if (part === 'elements' && index !== null) {
      words.push(`Obstruction ${index + 1}`);
      i++;
    } else {
      words.push(LABELS[part] ?? part);
    }
  }
  return words.join(' › ');
}

const LABELS: Record<string, string> = {
  hall: 'Hall',
  screen: 'Screen',
  sections: 'Sections',
  widthM: 'Width',
  depthM: 'Depth',
  heightM: 'Height',
  bottomElevationM: 'Elevation',
  curvatureRadiusM: 'Curvature radius',
  firstRowDistanceM: 'First row distance',
  rowPitchM: 'Row pitch',
  seatWidthM: 'Seat width',
  aisleWidthM: 'Aisle width',
  startElevationM: 'Start elevation',
  riserM: 'Riser',
  curveRadiusM: 'Curve radius',
  seats: 'Seats',
  label: 'Label',
  code: 'Code',
  name: 'Name',
  category: 'Category',
  unsellableSeats: 'Not for sale',
  offsetXM: 'Offset',
  floorLevel: 'Floor',
  box: 'Position',
};

/** The DOM id of the input editing `path`, so the report can move focus to it. */
export const fieldId = (path: string) => `layout-field-${path.replaceAll('.', '-')}`;
