import { AuditoriumIllustration } from './AuditoriumIllustration';

export function HomePage() {
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col items-center px-6 pt-10 pb-16 text-center">
      <title>Theatre Buddy – Find your seat. Feel your view. Enjoy the show.</title>
      <AuditoriumIllustration className="w-full max-w-3xl" />
      <h1 className="mt-6 max-w-3xl font-display text-4xl font-extrabold tracking-[0.01em] text-balance sm:text-5xl">
        See the screen from your seat before you book.
      </h1>
      <p className="mt-5 max-w-xl text-lg text-pretty text-projector-muted">
        Theatre Buddy shows you the view from any seat in 3D, finds seats together for your whole
        group, and holds them while you pay.
      </p>
      <p className="mt-10 max-w-md text-sm text-projector-muted">
        We're opening Theatre Buddy in stages. Theatres, show times and booking arrive in the next
        releases.
      </p>
    </section>
  );
}
