import type { ReactNode } from 'react';

type Tone = 'success' | 'danger' | 'neutral';

const tones: Record<Tone, string> = {
  success: 'border-success/60',
  danger: 'border-danger/70',
  neutral: 'border-house-600',
};

interface InlineAlertProps {
  tone?: Tone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

/**
 * A message inside the page flow. Errors say what happened and what to do next
 * (docs/11 §9). `role="alert"` is only used for problems, so screen readers
 * announce failures but not routine success messages.
 */
export function InlineAlert({ tone = 'neutral', title, children, action }: InlineAlertProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-lg border-l-4 bg-house-900 p-4 ${tones[tone]}`}
    >
      <p className="font-semibold text-projector">{title}</p>
      {children && <div className="mt-1 text-sm text-projector-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
