import type { LayoutIssueDto, LayoutSpec, LayoutValidationReport } from '@theatre-buddy/contracts';
import { generateLayout, validateLayout } from '@theatre-buddy/venue-geometry';

/**
 * Dry run of what publishing a spec would do (docs/05 §3.6): generate the seats, run the
 * geometry checks, and check the seat categories against the theatre's own. Mirrors the
 * checks in layouts/layout-store.ts `createLayoutVersion`, which stays the authority on save.
 */
export function validateSpec(
  spec: LayoutSpec,
  categoryCodes: readonly string[],
): LayoutValidationReport {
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
    valid: issues.length === 0,
    seatCount: generated.seats.length,
    sellableSeatCount: generated.seats.filter((s) => s.sellable).length,
    wheelchairSpaces: generated.seats.filter((s) => s.seatType === 'WHEELCHAIR_SPACE').length,
    issues,
  };
}
