import { seatEye } from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { makeLayout } from '../../test/layout-fixture';
import { buildSightlineDiagram } from './fallback/sightline';
import { explainMetrics } from './overlays/metric-explanations';
import { qualitySettings, qualityTier } from './quality/quality';

const layout = makeLayout();
const seat = (label: string) => layout.seats.find((s) => s.label === label)!;

describe('metric explanations', () => {
  const ideal = {
    distanceM: 12,
    distanceInScreenWidths: 1.3,
    horizontalViewingAngleDeg: 38,
    offAxisDeg: 4,
    verticalAngleToTopDeg: 15,
    obstruction: 0,
  };

  it('reads every metric with a value, a verdict and a sentence', () => {
    const readings = explainMetrics(ideal, 92);
    expect(readings.map((r) => r.label)).toEqual([
      'View score',
      'Distance to the screen',
      'Distance in screen widths',
      'Horizontal viewing angle',
      'Off-centre angle',
      'Looking up to the top',
      'Could be hidden',
    ]);
    expect(readings.every((r) => r.verdict === 'good')).toBe(true);
    expect(readings.map((r) => r.value)).toEqual([
      '92 / 100',
      '12.0 m',
      '1.30 ×',
      '38°',
      '4°',
      '15°',
      '0%',
    ]);
    for (const reading of readings) expect(reading.explanation).toMatch(/\.$/);
  });

  it('uses the thresholds from docs/05 §7', () => {
    const front = explainMetrics(
      {
        distanceM: 4,
        distanceInScreenWidths: 0.5,
        horizontalViewingAngleDeg: 75,
        offAxisDeg: 40,
        verticalAngleToTopDeg: 42,
        obstruction: 0.3,
      },
      30,
    );
    const verdict = (key: string) => front.find((r) => r.key === key)!;
    expect(verdict('widths').verdict).toBe('poor');
    expect(verdict('widths').explanation).toMatch(/Closer than one screen width/);
    expect(verdict('hva').explanation).toMatch(/more than 60°/);
    expect(verdict('offAxis').verdict).toBe('poor');
    expect(verdict('neck').explanation).toMatch(/More than 35°/);
    expect(verdict('obstruction').value).toBe('30%');
    expect(verdict('obstruction').verdict).toBe('poor');
  });
});

describe('quality tier', () => {
  it('drops to the low tier for software renderers and weak devices', () => {
    expect(qualityTier({ renderer: 'ANGLE (Google, SwiftShader)', cores: 8, memoryGb: 8 })).toBe(
      'low',
    );
    expect(qualityTier({ renderer: 'Apple M3', cores: 2, memoryGb: 8 })).toBe('low');
    expect(qualityTier({ renderer: null, cores: 8, memoryGb: 2 })).toBe('low');
    expect(qualityTier({ renderer: 'Apple M3', cores: 10, memoryGb: undefined })).toBe('high');
  });

  it('clamps the device pixel ratio', () => {
    expect(qualitySettings('high').dpr).toEqual([1, 2]);
    expect(qualitySettings('low').dpr).toEqual([1, 1]);
    expect(qualitySettings('low').antialias).toBe(false);
  });
});

describe('sightline diagram', () => {
  it('draws the eye, the picture and the heads directly in front', () => {
    const c5 = seat('C5');
    const diagram = buildSightlineDiagram(layout, c5);
    const eye = seatEye(c5);
    expect(diagram.side.eye).toEqual({ z: eye.z, y: eye.y });
    expect(diagram.side.screen).toEqual({ z: 0, bottom: 1, top: 4.5 });
    // Rows A and B are in front of C.
    expect(diagram.side.heads).toHaveLength(2);
    expect(diagram.side.heads.every((h) => h.z < eye.z && h.y > 1)).toBe(true);
    expect(diagram.side.steps.map((s) => s.top)).toEqual([0.3, 0.6]);
    expect(diagram.top.seats.filter((s) => s.viewed)).toEqual([
      { id: c5.id, x: c5.position.x, z: c5.position.z, viewed: true },
    ]);
    // The wedge runs from the eye to both edges of the picture.
    expect(diagram.top.wedge[0]).toEqual({ x: eye.x, z: eye.z });
    expect(diagram.top.wedge[1]).toEqual({ x: -4, z: 0 });
    expect(diagram.top.wedge[diagram.top.wedge.length - 1]).toEqual({ x: 4, z: 0 });
  });
});
