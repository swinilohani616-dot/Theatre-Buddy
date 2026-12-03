import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdminHallDetail, LayoutSpec } from '@theatre-buddy/contracts';
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  adminVenueKeys,
  createLayoutVersion,
  fetchLayoutSpec,
  publishLayoutVersion,
  validateLayoutOnServer,
} from '../api';
import { previewLayout, previewSeatModel } from './preview-layout';
import { editableSpec } from './spec-builder';
import { checkLayout, serverLayoutErrors, type ServerLayoutErrors } from './validation';

/** A version saved from the editor: publishing it again must not create a duplicate. */
interface SavedDraft {
  id: string;
  version: number;
  spec: LayoutSpec;
}

const NO_SERVER_ERRORS: ServerLayoutErrors = { fieldErrors: {}, issues: [], message: null };

/**
 * State and actions of the layout editor: the spec being edited, the live validation report
 * and preview (computed from a deferred copy so typing stays responsive), and the save /
 * check / publish calls with their server errors mapped onto editor fields.
 */
export function useLayoutEditor(
  hall: AdminHallDetail,
  initial: LayoutSpec,
  initialDraft: SavedDraft | null,
) {
  const queryClient = useQueryClient();
  const [spec, setSpecState] = useState(initial);
  const [saved, setSaved] = useState<SavedDraft | null>(initialDraft);
  /** The spec as last loaded or saved: anything else is an unsaved change. */
  const [baseline, setBaseline] = useState(initial);
  const [server, setServer] = useState<{ for: LayoutSpec; errors: ServerLayoutErrors } | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const deferred = useDeferredValue(spec);
  const codes = useMemo(() => hall.seatCategories.map((c) => c.code), [hall.seatCategories]);
  const report = useMemo(() => checkLayout(deferred, codes), [deferred, codes]);
  // The preview needs a contract-valid spec; geometry problems are still drawn (that is how
  // the admin sees them), only an unparseable spec has no preview.
  const layout = useMemo(
    () => (report.spec ? previewLayout(report.spec, hall.seatCategories) : null),
    [report.spec, hall.seatCategories],
  );
  const model = useMemo(
    () => (layout ? previewSeatModel(layout, hall.venue.currency) : null),
    [layout, hall.venue.currency],
  );

  const setSpec = useCallback((next: LayoutSpec) => {
    setSpecState(next);
    setNotice(null);
  }, []);

  const dirty = spec !== baseline;
  const serverErrors = server && server.for === spec ? server.errors : NO_SERVER_ERRORS;
  const clientValid = Object.keys(report.fieldErrors).length === 0 && report.issues.length === 0;
  const valid = clientValid && deferred === spec;

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminVenueKeys.versions(hall.id) }),
      queryClient.invalidateQueries({ queryKey: adminVenueKeys.hall(hall.id) }),
      queryClient.invalidateQueries({ queryKey: adminVenueKeys.detail(hall.venue.id) }),
    ]);

  /** Saves the current spec as a new draft unless it already is one. */
  const ensureSaved = async (current: LayoutSpec): Promise<SavedDraft> => {
    if (saved && saved.spec === current) return saved;
    const created = await createLayoutVersion(hall.id, current);
    const draft = { id: created.id, version: created.version, spec: current };
    setSaved(draft);
    setBaseline(current);
    return draft;
  };

  const fail = (current: LayoutSpec) => (error: unknown) =>
    setServer({ for: current, errors: serverLayoutErrors(error) });

  const save = useMutation({
    mutationFn: (current: LayoutSpec) => ensureSaved(current),
    onSuccess: (draft) => {
      setServer(null);
      setNotice(`Saved as draft version ${draft.version}.`);
      void invalidate();
    },
    onError: (error, current) => fail(current)(error),
  });

  const publish = useMutation({
    mutationFn: async (current: LayoutSpec) => {
      const draft = await ensureSaved(current);
      await publishLayoutVersion(draft.id);
      return draft;
    },
    onSuccess: (draft) => {
      setServer(null);
      setNotice(`Version ${draft.version} is published. New shows in ${hall.name} will use it.`);
      void invalidate();
    },
    onError: (error, current) => fail(current)(error),
  });

  const check = useMutation({
    mutationFn: (current: LayoutSpec) => validateLayoutOnServer(hall.id, current),
    onSuccess: (result, current) => {
      setServer({
        for: current,
        errors: { fieldErrors: {}, issues: result.issues, message: null },
      });
      setNotice(
        result.valid
          ? `The server accepts this layout: ${result.seatCount} seats, ${result.sellableSeatCount} for sale.`
          : null,
      );
    },
    onError: (error, current) => fail(current)(error),
  });

  /** Publishes an existing draft version from the history. */
  const publishVersion = useMutation({
    mutationFn: (layoutId: string) => publishLayoutVersion(layoutId),
    onSuccess: () => {
      setNotice('Version published.');
      void invalidate();
    },
    onError: (error) => setServer({ for: spec, errors: serverLayoutErrors(error) }),
  });

  /** Loads a stored version into the editor as the starting point. */
  const loadVersion = useMutation({
    mutationFn: (layoutId: string) =>
      queryClient.fetchQuery({
        queryKey: adminVenueKeys.spec(layoutId),
        queryFn: ({ signal }) => fetchLayoutSpec(layoutId, { signal }),
        staleTime: Infinity,
      }),
    onSuccess: (stored) => {
      const loaded = editableSpec(stored.spec);
      if (!loaded) {
        setNotice(`Version ${stored.version} could not be read.`);
        return;
      }
      setSpecState(loaded);
      setBaseline(loaded);
      setSaved(
        stored.status === 'DRAFT' ? { id: stored.id, version: stored.version, spec: loaded } : null,
      );
      setServer(null);
      setNotice(`Loaded version ${stored.version}. Changes are saved as a new version.`);
    },
    onError: (error) => setServer({ for: spec, errors: serverLayoutErrors(error) }),
  });

  const busy =
    save.isPending ||
    publish.isPending ||
    check.isPending ||
    publishVersion.isPending ||
    loadVersion.isPending;

  return {
    spec,
    setSpec,
    report,
    layout,
    model,
    dirty,
    valid,
    busy,
    notice,
    serverErrors,
    saved,
    save: () => save.mutate(spec),
    publish: () => publish.mutate(spec),
    check: () => check.mutate(spec),
    publishVersion: (layoutId: string) => publishVersion.mutate(layoutId),
    loadVersion: (layoutId: string) => loadVersion.mutate(layoutId),
  };
}

export type LayoutEditorState = ReturnType<typeof useLayoutEditor>;
