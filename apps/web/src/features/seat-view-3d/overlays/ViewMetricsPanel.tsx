import type { LayoutSeat } from '@theatre-buddy/contracts';
import { explainMetrics, type MetricReading, type Verdict } from './metric-explanations';

const VERDICT_TEXT_CLASS: Record<Verdict, string> = {
  good: 'text-success-bright',
  fair: 'text-marquee',
  poor: 'text-signal',
};
const VERDICT_FILL_CLASS: Record<Verdict, string> = {
  good: 'bg-success-bright',
  fair: 'bg-marquee',
  poor: 'bg-signal',
};

/** Groups, in the order a person weighs a seat: how far, at what angles, what's in the way. */
const GROUPS: { title: string; keys: string[] }[] = [
  { title: 'Distance', keys: ['distance', 'widths'] },
  { title: 'Angles', keys: ['hva', 'offAxis', 'neck'] },
  { title: 'In the way', keys: ['obstruction'] },
];

function VerdictTag({ reading }: { reading: MetricReading }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm font-semibold ${VERDICT_TEXT_CLASS[reading.verdict]}`}
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${VERDICT_FILL_CLASS[reading.verdict]}`}
      />
      {reading.summary}
    </span>
  );
}

/**
 * The seat's view in numbers, on the stage (docs/05 §7): the view score as a meter first,
 * then distance, angles and obstruction, each with its value in mono, a plain-language
 * verdict and one sentence on what it means. DOM, not canvas, so it is readable by screen
 * readers and works without WebGL.
 */
export function ViewMetricsPanel({ seat }: { seat: LayoutSeat }) {
  const readings = explainMetrics(seat.viewMetrics, seat.viewScore);
  const byKey = new Map(readings.map((r) => [r.key, r]));
  const score = byKey.get('score')!;
  const pct = Math.max(0, Math.min(100, seat.viewScore));

  return (
    <section
      aria-label={`View from ${seat.label} in numbers`}
      className="grid items-start gap-3 @3xl:grid-cols-[minmax(14rem,1fr)_2fr]"
    >
      <dl className="rounded-md border border-stage-line bg-stage-raised p-4">
        <div data-metric="score">
          <dt className="text-sm text-bone-muted">{score.label}</dt>
          <dd className="mt-1">
            <span className="font-mono text-bone">
              <span className="text-4xl leading-none font-semibold tabular">{seat.viewScore}</span>
              <span className="text-lg text-bone-muted"> / 100</span>
            </span>
            <div className="mt-2">
              <VerdictTag reading={score} />
            </div>
            <div
              role="meter"
              aria-label="View score"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={seat.viewScore}
              aria-valuetext={`${seat.viewScore} out of 100, ${score.summary.toLowerCase()}`}
              className="relative mt-3 h-2 overflow-hidden rounded-full bg-stage-line"
            >
              <div
                className={`h-full rounded-full ${VERDICT_FILL_CLASS[score.verdict]}`}
                style={{ width: `${pct}%` }}
              />
              {/* Where "fair" (50) and "good" (75) begin. */}
              <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px bg-stage" />
              <span aria-hidden="true" className="absolute inset-y-0 left-3/4 w-px bg-stage" />
            </div>
            <p className="mt-3 text-sm text-bone-muted">{score.explanation}</p>
          </dd>
        </div>
      </dl>

      <div className="rounded-md border border-stage-line bg-stage-raised px-4 py-1">
        {GROUPS.map((group) => (
          <div key={group.title} className="border-b border-stage-line py-3 last:border-b-0">
            <h3 className="text-xs font-semibold text-bone-muted">{group.title}</h3>
            <dl className="mt-1 flex flex-col gap-3">
              {group.keys.map((key) => {
                const reading = byKey.get(key)!;
                return (
                  <div
                    key={key}
                    data-metric={key}
                    className="grid grid-cols-[1fr_auto] items-baseline gap-x-4"
                  >
                    <dt className="text-sm font-semibold text-bone">{reading.label}</dt>
                    <dd className="text-right">
                      <span className="font-mono text-lg font-semibold text-bone tabular">
                        {reading.value}
                      </span>
                    </dd>
                    <dd className="col-span-2 mt-0.5 text-sm text-bone-muted">
                      {key !== 'distance' && (
                        <>
                          <VerdictTag reading={reading} />
                          <span aria-hidden="true"> · </span>
                        </>
                      )}
                      {reading.explanation}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
