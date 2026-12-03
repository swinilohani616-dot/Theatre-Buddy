import type { LayoutIssueDto, LayoutSpec } from '@theatre-buddy/contracts';
import { describePath, fieldId, type EditorReport, type FieldErrors } from './validation';

const ISSUE_TITLES: Record<LayoutIssueDto['code'], string> = {
  OUT_OF_BOUNDS: 'Outside the walls',
  TOO_CLOSE_TO_SCREEN: 'Too close to the screen',
  OVERLAP: 'Overlapping seats',
  ABOVE_CEILING: 'Too close to the ceiling',
  UNKNOWN_UNSELLABLE_SEAT: 'Seat does not exist',
  DUPLICATE_LABEL: 'Duplicate seat labels',
  NO_SELLABLE_SEATS: 'Nothing to sell',
  UNKNOWN_CATEGORY: 'Unknown seat category',
};

interface Props {
  report: EditorReport;
  spec: LayoutSpec;
  /** Errors from the last server response, already mapped onto editor paths and issues. */
  serverFields: FieldErrors;
  serverIssues: LayoutIssueDto[];
}

/** Moves focus to the field an error is about (opens its row first if needed). */
function focusField(path: string) {
  document.getElementById(fieldId(path))?.focus();
}

/**
 * The validation report (docs/05 §3.6): field problems (with a link to each field), then
 * geometry problems from `validateLayout`, then anything the server reported. Publishing is
 * blocked while anything is listed here.
 */
export function ValidationPanel({ report, spec, serverFields, serverIssues }: Props) {
  const fields = { ...serverFields, ...report.fieldErrors };
  const fieldEntries = Object.entries(fields);
  const issues = [...report.issues, ...serverIssues];
  const ok = fieldEntries.length === 0 && issues.length === 0;

  return (
    <section
      aria-labelledby="layout-validation-title"
      className={`rounded-lg border-l-4 bg-house-900 p-4 ${ok ? 'border-success/60' : 'border-danger/70'}`}
    >
      <h2 id="layout-validation-title" className="font-semibold">
        {ok ? 'Layout is valid' : `${fieldEntries.length + issues.length} problems to fix`}
      </h2>
      <p className="mt-1 text-sm text-projector-muted" aria-live="polite">
        {report.spec
          ? `${report.seatCount} seats, ${report.sellableSeatCount} for sale, ${report.wheelchairSpaces} wheelchair spaces.`
          : 'Fix the fields below to see seat counts.'}
      </p>
      {fieldEntries.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-sm" aria-label="Field problems">
          {fieldEntries.map(([path, message]) => (
            <li key={path}>
              <button
                type="button"
                className="text-left underline decoration-danger/60 underline-offset-2 hover:text-projector"
                onClick={() => focusField(path)}
              >
                {describePath(path, report.spec ?? spec)}
              </button>
              : <span className="text-danger">{message}</span>
            </li>
          ))}
        </ul>
      )}
      {issues.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2 text-sm" aria-label="Geometry problems">
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${index}`}>
              <span className="font-semibold">{ISSUE_TITLES[issue.code]}:</span>{' '}
              <span className="text-danger">{issue.message}</span>
              {issue.seats.length > 0 && (
                <span className="text-projector-muted"> (seats {issue.seats.join(', ')})</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
