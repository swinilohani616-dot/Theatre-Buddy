import type { ViewMetrics } from '@theatre-buddy/contracts';

/**
 * Plain-language readings of the view metrics (docs/05 §7). Thresholds come from the same
 * guidance the view score uses: 1.0–1.6 screen widths away, a horizontal viewing angle of
 * at least 30° (SMPTE) and ideally 36–40° (THX), off-axis ≤ 15°, looking up ≤ 35°.
 */

export type Verdict = 'good' | 'fair' | 'poor';

export interface MetricReading {
  key: string;
  label: string;
  value: string;
  verdict: Verdict;
  /** The verdict in two or three plain words, e.g. "Ideal distance". */
  summary: string;
  /** One short sentence: what the number means for this seat. */
  explanation: string;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

function distanceSummary(widths: number): string {
  if (widths < 0.7) return 'Very close';
  if (widths < 1) return 'Close';
  if (widths <= 1.6) return 'Ideal distance';
  if (widths <= 2.2) return 'A little far';
  return 'Far';
}

export function explainMetrics(m: ViewMetrics, score: number): MetricReading[] {
  const widths = m.distanceInScreenWidths;
  const hva = m.horizontalViewingAngleDeg;
  return [
    {
      key: 'score',
      label: 'View score',
      value: `${score} / 100`,
      verdict: score >= 75 ? 'good' : score >= 50 ? 'fair' : 'poor',
      summary: score >= 75 ? 'Great view' : score >= 50 ? 'Fair view' : 'Poor view',
      explanation:
        'Combines how much of your view the screen fills, how far off-centre you sit, neck comfort, and how much could be hidden.',
    },
    {
      key: 'distance',
      label: 'Distance to the screen',
      value: `${m.distanceM.toFixed(1)} m`,
      verdict:
        widths >= 1 && widths <= 1.6 ? 'good' : widths >= 0.7 && widths <= 2.2 ? 'fair' : 'poor',
      summary: distanceSummary(widths),
      explanation: 'From your eyes to the middle of the picture.',
    },
    {
      key: 'widths',
      label: 'Distance in screen widths',
      value: `${widths.toFixed(2)} ×`,
      verdict:
        widths >= 1 && widths <= 1.6 ? 'good' : widths >= 0.7 && widths <= 2.2 ? 'fair' : 'poor',
      summary: distanceSummary(widths),
      explanation:
        widths < 1
          ? 'Closer than one screen width: the picture is bigger than your eyes can take in at once.'
          : widths <= 1.6
            ? 'Between 1 and 1.6 screen widths away, the range considered ideal for cinema.'
            : 'More than 1.6 screen widths away: comfortable, but the picture feels smaller.',
    },
    {
      key: 'hva',
      label: 'Horizontal viewing angle',
      value: `${hva.toFixed(0)}°`,
      verdict: hva >= 30 && hva <= 45 ? 'good' : hva >= 22 && hva <= 60 ? 'fair' : 'poor',
      summary:
        hva > 60
          ? 'Too wide to take in'
          : hva > 45
            ? 'Very immersive'
            : hva >= 30
              ? 'Ideal width'
              : hva >= 22
                ? 'A little small'
                : 'Looks small',
      explanation:
        hva > 60
          ? 'The screen fills more than 60° of your view, so you will turn your head to follow the action.'
          : hva >= 30
            ? 'How wide the screen looks. 30° or more is the cinema recommendation; 36–40° is ideal.'
            : 'The screen fills less than the recommended 30° of your view, so it looks small.',
    },
    {
      key: 'offAxis',
      label: 'Off-centre angle',
      value: `${m.offAxisDeg.toFixed(0)}°`,
      verdict: m.offAxisDeg <= 15 ? 'good' : m.offAxisDeg <= 35 ? 'fair' : 'poor',
      summary:
        m.offAxisDeg <= 15
          ? 'Head-on'
          : m.offAxisDeg <= 35
            ? 'Slightly to the side'
            : 'From the side',
      explanation:
        m.offAxisDeg <= 15
          ? 'You face the screen almost head-on, so the picture keeps its shape.'
          : m.offAxisDeg <= 35
            ? 'You see the screen a little from the side; most people do not notice below 35°.'
            : 'You see the screen from the side, so the picture looks noticeably skewed.',
    },
    {
      key: 'neck',
      label: 'Looking up to the top',
      value: `${m.verticalAngleToTopDeg.toFixed(0)}°`,
      verdict:
        m.verticalAngleToTopDeg <= 25 ? 'good' : m.verticalAngleToTopDeg <= 35 ? 'fair' : 'poor',
      summary:
        m.verticalAngleToTopDeg <= 25
          ? 'Comfortable'
          : m.verticalAngleToTopDeg <= 35
            ? 'Some head tilt'
            : 'Stiff neck likely',
      explanation:
        m.verticalAngleToTopDeg > 35
          ? 'More than 35° up to the top of the picture: expect a stiff neck in a long film.'
          : 'How far you tilt your head to see the top of the picture. Up to 35° is comfortable.',
    },
    {
      key: 'obstruction',
      label: 'Could be hidden',
      value: pct(m.obstruction),
      verdict: m.obstruction <= 0.02 ? 'good' : m.obstruction <= 0.1 ? 'fair' : 'poor',
      summary:
        m.obstruction === 0
          ? 'Clear view'
          : m.obstruction <= 0.02
            ? 'Almost clear'
            : m.obstruction <= 0.1
              ? 'Heads in view at times'
              : 'Often blocked',
      explanation:
        m.obstruction === 0
          ? 'Nothing blocks the picture, even with every seat in front taken.'
          : 'Share of the picture that heads in front or a pillar could hide, assuming every seat in front is taken. The lower half counts double because subtitles live there.',
    },
  ];
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
};
