import type { HALL_STATUSES } from '@theatre-buddy/contracts';
import type { VenueStatus } from './api';

const VENUE_STATUS: Record<VenueStatus, { label: string; className: string }> = {
  ACTIVE: { label: 'Active', className: 'border-success/60 text-success' },
  DRAFT: { label: 'Draft', className: 'border-house-600 text-projector-muted' },
  INACTIVE: { label: 'Inactive', className: 'border-danger/60 text-danger' },
};

/** Status pill: text plus colour, never colour alone (docs/11). */
export function VenueStatusBadge({ status }: { status: VenueStatus }) {
  const { label, className } = VENUE_STATUS[status];
  return (
    <span
      className={`inline-block rounded-sm border px-2 py-0.5 text-xs font-semibold ${className}`}
    >
      {label}
    </span>
  );
}

export function HallStatusBadge({ status }: { status: (typeof HALL_STATUSES)[number] }) {
  return status === 'ACTIVE' ? (
    <span className="inline-block rounded-sm border border-success/60 px-2 py-0.5 text-xs font-semibold text-success">
      Active
    </span>
  ) : (
    <span className="inline-block rounded-sm border border-danger/60 px-2 py-0.5 text-xs font-semibold text-danger">
      Inactive
    </span>
  );
}

export const VENUE_TYPE_LABELS = {
  CINEMA: 'Cinema',
  THEATRE: 'Theatre',
  AUDITORIUM: 'Auditorium',
  CONCERT_HALL: 'Concert hall',
  OTHER: 'Other',
} as const;
