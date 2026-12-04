import type { ReactNode } from 'react';

/** Narrow, centred column for sign-in and registration. */
export function AuthLayout({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto w-full max-w-md px-6 py-14">
      <title>{`${title} – Theatre Buddy`}</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">{title}</h1>
      <p className="mt-2 text-projector-muted">{intro}</p>
      <div className="mt-8">{children}</div>
    </section>
  );
}

/** Only allow redirects to paths on this site after sign-in (no open redirects). */
export function safeNextPath(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}
