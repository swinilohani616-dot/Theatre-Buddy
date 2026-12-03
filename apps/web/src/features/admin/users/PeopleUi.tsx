import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ApiError } from '../../../api/client';
import { ButtonLink } from '../../../design-system/Button';
import { useSession } from '../../../auth/session';
import { isPlatformAdmin } from '../access';

/**
 * Building blocks shared by the Phase 8C admin sections (users, audit log, coupons).
 * They live here, in the users folder, so the sections do not touch the shared admin shell.
 */

/** The people sections are for platform admins; staff who open them by URL see why not. */
export function PlatformAdminOnly({ title, children }: { title: string; children: ReactNode }) {
  const { user } = useSession();
  if (!isPlatformAdmin(user)) {
    return (
      <section className="flex flex-col gap-3">
        <title>{`${title} – Admin – Theatre Buddy`}</title>
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        <p className="text-projector-muted">This section is for platform admins only.</p>
        <ButtonLink to="/admin" variant="secondary" className="self-start">
          Back to the overview
        </ButtonLink>
      </section>
    );
  }
  return children;
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  error?: string | undefined;
  children: ReactNode;
}

/** A labelled `<select>` styled like TextField, with its error wired for screen readers. */
export function SelectField({
  label,
  error,
  className = '',
  children,
  ...props
}: SelectFieldProps) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-projector">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`w-full min-w-0 rounded-md border bg-house-800 px-3 py-2.5 text-projector ${
          error ? 'border-danger' : 'border-house-600'
        }`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type Tone = 'neutral' | 'good' | 'bad' | 'accent';
const TONES: Record<Tone, string> = {
  neutral: 'border-house-600 text-projector-muted',
  good: 'border-success/60 text-success',
  bad: 'border-danger/70 text-danger',
  accent: 'border-aisle/70 text-signal-text',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-semibold ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

/** Table wrapper: horizontal scroll on narrow screens, consistent cell styles. */
export function DataTable({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-house-600">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_tbody_tr]:border-t [&_tbody_tr]:border-house-800">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export const headCell = 'bg-house-900 font-semibold text-projector-muted';

/** Previous/next paging over cursors, keeping a stack of the cursors already visited. */
export function Pager({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  busy,
}: {
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  busy?: boolean;
}) {
  if (!hasPrevious && !hasNext) return null;
  const cls =
    'rounded-md border border-house-600 px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50 hover:bg-house-800';
  return (
    <nav aria-label="Pages" className="mt-3 flex justify-end gap-2">
      <button type="button" className={cls} disabled={!hasPrevious || busy} onClick={onPrevious}>
        Previous
      </button>
      <button type="button" className={cls} disabled={!hasNext || busy} onClick={onNext}>
        Next
      </button>
    </nav>
  );
}

/** "4 Dec 2026, 8:30 pm" in the viewer's time zone (admin timestamps are not show times). */
export function formatInstant(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(iso))
    .replace(/\b(AM|PM)\b/, (m) => m.toLowerCase());
}

/** A readable message for a failed admin write. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Try again.';
}
