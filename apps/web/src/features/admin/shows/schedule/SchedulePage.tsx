import type { AdminOperationsOptions, ScheduleShowsResponse } from '@theatre-buddy/contracts';
import { ApiError } from '../../../../api/client';
import { Button, ButtonLink } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../../design-system/States';
import { formatDateTime, todayIn } from '../../../../lib/format';
import { PageHeader } from '../ui/PageHeader';
import { useOperationsOptions } from '../useOptions';
import { emptyDraft } from './schedule-form';
import { ScheduleForm } from './ScheduleForm';
import { SchedulePreviewTable } from './SchedulePreviewTable';
import { useSchedule } from './useSchedule';

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.';

/** /admin/shows/new: schedule shows over a date range, with a preview of clashes. */
export function SchedulePage() {
  const options = useOperationsOptions();
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Schedule shows" back={{ to: '/admin/shows', label: 'Shows' }} />
      {options.isError ? (
        <QueryError error={options.error} onRetry={() => void options.refetch()} />
      ) : !options.data ? (
        <Skeleton className="h-96 w-full" />
      ) : !options.data.venues.some((v) => v.canManage) ? (
        <EmptyState title="You cannot schedule shows">
          Only theatre managers can schedule shows.
        </EmptyState>
      ) : (
        <Scheduler options={options.data} />
      )}
    </section>
  );
}

function Scheduler({ options }: { options: AdminOperationsOptions }) {
  const today = todayIn(options.venues[0]?.timezone ?? 'Asia/Kolkata');
  const schedule = useSchedule(emptyDraft(today));
  const venue = options.venues.find((v) => v.id === schedule.draft.venueId);

  if (schedule.create.data) {
    return (
      <ScheduleResult
        result={schedule.create.data}
        timezone={venue?.timezone ?? 'Asia/Kolkata'}
        venueId={schedule.draft.venueId}
        hallId={schedule.draft.hallId}
      />
    );
  }
  return (
    <form
      noValidate
      aria-label="Schedule shows"
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        schedule.runPreview();
      }}
    >
      <ScheduleForm
        options={options}
        draft={schedule.draft}
        errors={schedule.errors}
        onChange={schedule.edit}
      />
      <div>
        <Button type="submit" variant="secondary" disabled={schedule.preview.isPending}>
          {schedule.preview.isPending ? 'Checking…' : 'Preview'}
        </Button>
      </div>
      {schedule.preview.isError && (
        <InlineAlert tone="danger" title="The preview failed">
          {errorText(schedule.preview.error)}
        </InlineAlert>
      )}
      {schedule.preview.data && (
        <>
          <SchedulePreviewTable preview={schedule.preview.data} />
          {schedule.create.isError && (
            <InlineAlert tone="danger" title="The shows could not be created">
              {errorText(schedule.create.error)}
            </InlineAlert>
          )}
          <div>
            <Button
              disabled={schedule.preview.data.createCount === 0 || schedule.create.isPending}
              onClick={schedule.runCreate}
            >
              {schedule.create.isPending
                ? 'Creating…'
                : `Create ${schedule.preview.data.createCount} ${schedule.preview.data.createCount === 1 ? 'show' : 'shows'}`}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

function ScheduleResult({
  result,
  timezone,
  venueId,
  hallId,
}: {
  result: ScheduleShowsResponse;
  timezone: string;
  venueId: string;
  hallId: string;
}) {
  const venueHall = `/admin/shows?${new URLSearchParams({ venueId, hallId }).toString()}`;
  return (
    <div className="flex flex-col gap-4">
      <InlineAlert
        tone="success"
        title={`${result.created.length} ${result.created.length === 1 ? 'show' : 'shows'} created`}
      >
        {result.skipped.length > 0 &&
          `${result.skipped.length} skipped because the hall was taken or the time had passed.`}
      </InlineAlert>
      {result.skipped.length > 0 && (
        <ul aria-label="Skipped shows" className="text-sm text-projector-muted">
          {result.skipped.map((s) => (
            <li key={s.startsAt}>
              {formatDateTime(s.startsAt, timezone)}: {s.reason.replaceAll('_', ' ').toLowerCase()}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <ButtonLink to={venueHall}>See the shows in this hall</ButtonLink>
        <ButtonLink to="/admin/shows" variant="secondary">
          All shows
        </ButtonLink>
      </div>
    </div>
  );
}
