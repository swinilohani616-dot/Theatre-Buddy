/** Temporary page for an admin section that is still being built (Phase 8). */
export function AdminPlaceholder({ title }: { title: string }) {
  return (
    <section className="flex flex-col gap-2">
      <title>{`${title} – Admin – Theatre Buddy`}</title>
      <h1 className="font-display text-3xl font-bold">{title}</h1>
      <p className="text-projector-muted">This section is being built.</p>
    </section>
  );
}
