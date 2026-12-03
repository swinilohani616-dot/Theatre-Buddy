import type { LayoutSeat } from '@theatre-buddy/contracts';
import { explainMetrics, VERDICT_TEXT, type Verdict } from './metric-explanations';

const VERDICT_CLASS: Record<Verdict, string> = {
  good: 'text-success',
  fair: 'text-aisle',
  poor: 'text-danger',
};

/**
 * The seat's view in numbers, each with a plain-language explanation (docs/05 §7). DOM,
 * not canvas, so it is readable by screen readers and works without WebGL.
 */
export function ViewMetricsPanel({ seat }: { seat: LayoutSeat }) {
  const readings = explainMetrics(seat.viewMetrics, seat.viewScore);
  return (
    <section aria-label={`View from ${seat.label} in numbers`}>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        {readings.map((reading) => (
          <div key={reading.key} data-metric={reading.key}>
            <dt className="text-sm text-projector-muted">{reading.label}</dt>
            <dd className="mt-0.5">
              <span className="tabular text-lg font-semibold text-projector">{reading.value}</span>{' '}
              <span className={`text-sm font-semibold ${VERDICT_CLASS[reading.verdict]}`}>
                {VERDICT_TEXT[reading.verdict]}
              </span>
              <p className="mt-0.5 text-sm text-projector-muted">{reading.explanation}</p>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
