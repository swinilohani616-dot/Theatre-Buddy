import type { Layout } from '@theatre-buddy/contracts';
import { screenPoint } from '@theatre-buddy/venue-geometry';

/**
 * The picture as a band of quads built from `screenPoint`, the same function the view
 * metrics sample. A flat screen is one quad; a curved screen is `columns` vertical strips
 * on its arc, so what the camera sees is exactly the surface the metrics measured.
 */

export const CURVED_SCREEN_COLUMNS = 32;

export interface ScreenMesh {
  /** x, y, z per vertex: (columns + 1) bottom vertices, then (columns + 1) top vertices. */
  positions: Float32Array;
  /** u, v per vertex (0..1), for a picture texture later. */
  uvs: Float32Array;
  /** Triangles, counter-clockwise seen from the audience (+z). */
  indices: number[];
  columns: number;
}

export function screenMesh(
  screen: Layout['screen'],
  curvedColumns = CURVED_SCREEN_COLUMNS,
): ScreenMesh {
  const columns = screen.curvatureRadiusM ? curvedColumns : 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const v of [0, 1]) {
    for (let i = 0; i <= columns; i++) {
      const u = i / columns - 0.5;
      const p = screenPoint(screen, u, v);
      positions.push(p.x, p.y, p.z);
      uvs.push(u + 0.5, v);
    }
  }
  const indices: number[] = [];
  const top = columns + 1;
  for (let i = 0; i < columns; i++) {
    // bottom-left, bottom-right, top-right, top-left: counter-clockwise from +z.
    indices.push(i, i + 1, top + i + 1, i, top + i + 1, top + i);
  }
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices,
    columns,
  };
}
