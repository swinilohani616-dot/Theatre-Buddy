import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Controls for the black stage (docs/13 §2): bone text on stage-raised surfaces, a 1 px
 * stage-line border instead of shadows, signal orange (with ink text, never white) for the
 * primary action and for a pressed toggle. Built here for the 3D viewer; R1 may promote
 * them to the design system.
 */

type Variant = 'primary' | 'secondary' | 'quiet';

const base =
  'inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-semibold ' +
  'transition-colors duration-[120ms] ease-out focus-visible:outline-bone ' +
  'disabled:cursor-not-allowed disabled:opacity-40';

const variants: Record<Variant, string> = {
  primary: 'bg-signal px-4 py-2.5 text-ink hover:bg-signal-deep active:bg-signal-deep',
  secondary:
    'border border-stage-line bg-stage-raised px-4 py-2.5 text-bone hover:border-bone-muted',
  quiet: 'px-3 py-2 text-bone-muted hover:bg-stage-raised hover:text-bone',
};

export function stageButtonClasses(variant: Variant = 'secondary', extra = ''): string {
  return `${base} ${variants[variant]} ${extra}`.trim();
}

interface StageButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  children: ReactNode;
}

export function StageButton({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: StageButtonProps) {
  return <button type={type} className={stageButtonClasses(variant, className)} {...props} />;
}

/** A message on the stage. Problems use role="alert" so screen readers announce them. */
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
