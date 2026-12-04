import type { ReactNode } from 'react';

type Tone = 'success' | 'danger' | 'neutral';

const tones: Record<Tone, string> = {
  success: 'border-l-success',
  danger: 'border-l-danger',
  neutral: 'border-l-gold',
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
      className={`rounded-md border border-l-2 border-line bg-paper px-5 py-4 ${tones[tone]}`}
    >
      <p className="font-ui font-medium text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
