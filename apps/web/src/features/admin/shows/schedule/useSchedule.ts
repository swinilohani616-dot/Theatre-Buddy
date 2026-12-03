import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ScheduleShowsRequest } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { adminShowKeys, createSchedule, previewSchedule } from '../api';
import { validateSchedule, type ScheduleDraft, type ScheduleErrors } from './schedule-form';

/**
 * The scheduler's flow: edit → Preview (server expands the recurrence and checks clashes) →
 * Create. Any edit after a preview discards it, so what is created is what was previewed.
 */
export function useSchedule(initial: ScheduleDraft) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [previewed, setPreviewed] = useState<ScheduleShowsRequest | null>(null);
  const preview = useMutation({ mutationFn: previewSchedule });
  const create = useMutation({
    mutationFn: createSchedule,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: adminShowKeys.allLists }),
  });

  const edit = (change: Partial<ScheduleDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setPreviewed(null);
    preview.reset();
    create.reset();
  };

  const runPreview = () => {
    const result = validateSchedule(draft);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setPreviewed(result.request);
    preview.mutate(result.request);
  };

  const runCreate = () => {
    if (previewed) create.mutate(previewed);
  };

  return { draft, edit, errors, preview, runPreview, create, runCreate, previewed };
}
