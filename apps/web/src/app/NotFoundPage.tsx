import { ButtonLink } from '../design-system/Button';

export function NotFoundPage() {
  return (
    <section className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-6 py-20 text-center">
      <title>Page not found – Theatre Buddy</title>
      <h1 className="font-display text-3xl font-bold">This page doesn't exist</h1>
      <p className="mt-3 text-projector-muted">
        The link may be old, or the address may have a typo.
      </p>
      <ButtonLink to="/" className="mt-8">
        Go to the home page
      </ButtonLink>
    </section>
  );
}
