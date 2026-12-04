import { ButtonLink } from '../design-system/Button';

export function NotFoundPage() {
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center px-4 py-20 sm:px-6">
      <title>Page not found – Theatre Buddy</title>
      <p
        aria-hidden="true"
        className="font-display text-[7rem] leading-none font-light text-gold/40 sm:text-[10rem]"
      >
        404
      </p>
      <h1 className="mt-2 font-display text-5xl font-light tracking-[-0.015em] sm:text-6xl">
        This page doesn't exist
      </h1>
      <p className="mt-4 max-w-md text-lg text-ink-muted">
        The link may be old, or the address may have a typo.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink to="/">Go to the home page</ButtonLink>
        <ButtonLink to="/movies" variant="secondary">
          See what's showing
        </ButtonLink>
      </div>
    </section>
  );
}
