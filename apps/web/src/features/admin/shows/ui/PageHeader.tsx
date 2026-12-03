import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** Page title with an optional back link and actions, shared by the admin operations pages. */
export function PageHeader({
  title,
  back,
  actions,
  children,
}: {
  title: string;
  back?: { to: string; label: string };
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      <title>{`${title} – Admin – Theatre Buddy`}</title>
      {back && (
        <Link to={back.to} className="text-sm text-projector-muted hover:text-projector">
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
