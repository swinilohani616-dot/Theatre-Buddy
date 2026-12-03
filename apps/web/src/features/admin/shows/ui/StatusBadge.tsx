import type { ShowStatus } from '@theatre-buddy/contracts';
import { SHOW_STATUS_LABEL } from '../model';

const TONES: Record<ShowStatus, string> = {
  SCHEDULED: 'border-house-600 text-projector-muted',
  ON_SALE: 'border-success/70 text-success',
  SALES_CLOSED: 'border-aisle/70 text-signal-text',
  CANCELLED: 'border-danger/70 text-danger',
  COMPLETED: 'border-house-600 text-projector-muted',
};

export function ShowStatusBadge({ status }: { status: ShowStatus }) {
  return (
    <span
      className={`inline-block rounded-sm border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[status]}`}
    >
      {SHOW_STATUS_LABEL[status]}
    </span>
  );
}
