import type { Layout } from '@theatre-buddy/contracts';

export type LoadingStep = 'code' | 'scene';

const STEPS: Record<LoadingStep, { text: string; value: number }> = {
  code: { text: 'Loading the 3D view', value: 1 },
  scene: { text: 'Building the auditorium', value: 2 },
};

/**
 * Shown while the 3D chunk downloads and the scene builds (docs/05 §6): the hall's outline
 * from the already-loaded layout, and which of the steps is under way.
 */
export function ViewerSkeleton({ layout, step }: { layout: Layout; step: LoadingStep }) {
  const { widthM: w, depthM: d } = layout.hall;
  const { text, value } = STEPS[step];
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-stage p-6">
      <svg
        viewBox={`${-w / 2 - 1} -1 ${w + 2} ${d + 2}`}
        className="h-1/2 max-h-64 w-auto opacity-70 motion-safe:animate-pulse"
        aria-hidden="true"
      >
        <rect
          x={-w / 2}
          y={0}
          width={w}
          height={d}
          fill="none"
          stroke="var(--color-stage-line)"
          strokeWidth={0.12}
        />
        <line
          x1={-layout.screen.widthM / 2}
          y1={0.3}
          x2={layout.screen.widthM / 2}
          y2={0.3}
          stroke="var(--color-bone)"
          strokeWidth={0.25}
        />
        {layout.rows.map((row) => (
          <line
            key={row.id}
            x1={-w / 2 + 1}
            x2={w / 2 - 1}
            y1={row.zM}
            y2={row.zM}
            stroke="var(--color-stage-line)"
            strokeWidth={0.18}
          />
        ))}
      </svg>
      <div className="flex w-56 flex-col gap-2">
        <p className="text-sm text-bone-muted">{text}</p>
        <div
          role="progressbar"
          aria-label={text}
          aria-valuemin={0}
          aria-valuemax={3}
          aria-valuenow={value}
          aria-valuetext={`Step ${value} of 3: ${text.toLowerCase()}`}
          className="h-1 overflow-hidden rounded-full bg-stage-raised"
        >
          <div
            className="h-full bg-signal transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${(value / 3) * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
}
