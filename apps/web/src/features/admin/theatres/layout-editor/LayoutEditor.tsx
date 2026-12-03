import type { AdminHallDetail, LayoutSpec } from '@theatre-buddy/contracts';
import { useCallback, useState } from 'react';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { HallScreenPanel } from './HallScreenPanel';
import { ObstructionsPanel } from './ObstructionsPanel';
import { PreviewPanel } from './PreviewPanel';
import { SectionPanel } from './SectionPanel';
import { addSection, removeSection } from './spec-builder';
import { useLayoutEditor } from './useLayoutEditor';
import { ValidationPanel } from './ValidationPanel';
import { VersionHistory } from './VersionHistory';

type Tab = 'hall' | 'seating' | 'obstructions';
const TABS: { id: Tab; label: string }[] = [
  { id: 'seating', label: 'Seating' },
  { id: 'hall', label: 'Hall and screen' },
  { id: 'obstructions', label: 'Pillars and obstructions' },
];

interface Props {
  hall: AdminHallDetail;
  initial: LayoutSpec;
  initialDraft: { id: string; version: number; spec: LayoutSpec } | null;
  startedFrom: string;
}

/**
 * The layout editor (docs/09 Phase 8): edit on the left, live preview, validation and
 * publishing on the right. Saving creates a new DRAFT version; publishing makes it the hall's
 * active layout for new shows (existing shows keep theirs).
 */
export function LayoutEditor({ hall, initial, initialDraft, startedFrom }: Props) {
  const editor = useLayoutEditor(hall, initial, initialDraft);
  const { spec, setSpec, report } = editor;
  const [tab, setTab] = useState<Tab>('seating');
  const [activeRow, setActiveRow] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const errors = { ...editor.serverErrors.fieldErrors, ...report.fieldErrors };
  const categories = hall.seatCategories.map((c) => ({ value: c.code, label: c.name }));
  const firstCategory = hall.seatCategories[0]?.code ?? 'REGULAR';

  const selectRow = useCallback((label: string) => {
    setActiveRow(label);
    setTab('seating');
    // Bring the row into view in the editor once it has rendered.
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[id^="layout-row-"]')].find((el) =>
        el.textContent?.startsWith(`Row ${label} `),
      );
      row?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
  }, []);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="text-sm text-projector-muted">Started from {startedFrom}.</p>
        <div role="tablist" aria-label="Layout settings" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`layout-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`layout-panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
                tab === t.id
                  ? 'bg-house-700 text-projector'
                  : 'text-projector-muted hover:text-projector'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Panels stay mounted (hidden) so typed-but-invalid text survives switching tabs. */}
        <div
          id="layout-panel-seating"
          role="tabpanel"
          aria-labelledby="layout-tab-seating"
          hidden={tab !== 'seating'}
        >
          <div className="flex flex-col gap-4">
            {errors.sections && <p className="text-sm text-danger">{errors.sections}</p>}
            {spec.sections.map((section, index) => (
              <SectionPanel
                key={index}
                spec={spec}
                index={index}
                categories={categories}
                errors={errors}
                rowErrors={report.rowErrors}
                activeRow={activeRow}
                onChange={setSpec}
                onRemove={() => setSpec(removeSection(spec, index))}
              />
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={spec.sections.length >= 8}
                onClick={() => setSpec(addSection(spec, 'stalls', firstCategory))}
              >
                Add a section
              </Button>
              <Button
                variant="secondary"
                disabled={spec.sections.length >= 8}
                onClick={() => setSpec(addSection(spec, 'balcony', firstCategory))}
              >
                Add a balcony
              </Button>
            </div>
          </div>
        </div>
        <div
          id="layout-panel-hall"
          role="tabpanel"
          aria-labelledby="layout-tab-hall"
          hidden={tab !== 'hall'}
        >
          <HallScreenPanel spec={spec} errors={errors} onChange={setSpec} />
        </div>
        <div
          id="layout-panel-obstructions"
          role="tabpanel"
          aria-labelledby="layout-tab-obstructions"
          hidden={tab !== 'obstructions'}
        >
          <ObstructionsPanel spec={spec} errors={errors} onChange={setSpec} />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-20 xl:self-start">
        <PreviewPanel
          layout={editor.layout}
          model={editor.model}
          unavailableReason={
            report.spec ? null : 'Fix the problems listed below to see the preview.'
          }
          activeRow={activeRow}
          onSelectRow={selectRow}
        />
        <ValidationPanel
          report={report}
          spec={spec}
          serverFields={editor.serverErrors.fieldErrors}
          serverIssues={editor.serverErrors.issues}
        />
        {editor.serverErrors.message && (
          <InlineAlert tone="danger" title="The server did not accept this layout">
            {editor.serverErrors.message}
          </InlineAlert>
        )}
        {editor.notice && (
          <p role="status" className="text-sm text-success">
            {editor.notice}
          </p>
        )}

        {hall.canManage ? (
          <div className="flex flex-col gap-3 rounded-lg bg-house-900 p-4">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={!editor.valid || editor.busy || editor.saved?.spec === spec}
                onClick={editor.save}
              >
                Save draft
              </Button>
              <Button
                variant="ghost"
                disabled={report.spec === null || editor.busy}
                onClick={editor.check}
              >
                Check on the server
              </Button>
              <Button disabled={!editor.valid || editor.busy} onClick={() => setConfirming(true)}>
                Publish…
              </Button>
            </div>
            <p className="text-xs text-projector-muted">
              {editor.dirty ? 'Unsaved changes.' : 'No unsaved changes.'} Published versions never
              change; existing shows keep the version they were scheduled with.
            </p>
            {confirming && (
              <div
                role="alertdialog"
                aria-labelledby="publish-confirm"
                className="rounded-md border border-aisle/60 p-3"
              >
                <p id="publish-confirm" className="text-sm">
                  Publish this layout ({report.seatCount} seats) as {hall.name}'s layout for new
                  shows?
                </p>
                <div className="mt-2 flex gap-2">
                  <Button
                    onClick={() => {
                      setConfirming(false);
                      editor.publish();
                    }}
                  >
                    Publish now
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <InlineAlert title="View only">
            Only the theatre's managers can save or publish layouts.
          </InlineAlert>
        )}

        <VersionHistory
          hallId={hall.id}
          canManage={hall.canManage}
          busy={editor.busy}
          onLoad={editor.loadVersion}
          onPublish={editor.publishVersion}
        />
      </div>
    </div>
  );
}
