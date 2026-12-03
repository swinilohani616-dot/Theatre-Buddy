import type { ReactNode } from 'react';

/**
 * A message on the black stage (docs/13 §2): bone text on a stage-raised surface with a
 * stage-line border; the design system's InlineAlert is for the paper page. Built here for
 * the 3D viewer; R1 may promote it as a `tone="stage"` InlineAlert. Problems use
 * role="alert" so screen readers announce them.
 */
export function StageAlert({
  tone = 'neutral',
  title,
  children,
}: {
  tone?: 'danger' | 'neutral';
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-md border border-stage-line border-l-4 bg-stage-raised p-4 ${
        tone === 'danger' ? 'border-l-signal' : 'border-l-bone-muted'
      }`}
    >
      <p className="font-semibold text-bone">{title}</p>
      {children && <div className="mt-1 text-sm text-bone-muted">{children}</div>}
    </div>
  );
}
