import type {
  AdminSeatCategory,
  Layout,
  LayoutSpec,
  SeatMap,
  ShowDetail,
} from '@theatre-buddy/contracts';
import { computeViewMetrics, generateLayout, viewScore } from '@theatre-buddy/venue-geometry';
import { buildSeatModel, type SeatModel } from '../../../seat-map/model';

/**
 * Turns an unsaved spec into the same `Layout` payload the API serves for a saved version,
 * so the customer seat map (2D) and 3D view render the draft exactly as customers will see
 * it after publishing. Ids are derived from labels (`seat-F7`), stable across edits so the
 * preview keeps its zoom and hover while the admin types.
 */

/** Grey for seat categories the theatre does not have yet (also reported as an issue). */
const UNKNOWN_COLOUR = '#6B6478';

export function previewLayout(spec: LayoutSpec, categories: AdminSeatCategory[]): Layout {
  const generated = generateLayout(spec);
  const metrics = computeViewMetrics(generated);
  const byCode = new Map(categories.map((c) => [c.code, c]));
  const usedCodes = [...new Set(generated.seats.map((s) => s.category))];
  const categoryId = (code: string) => byCode.get(code)?.id ?? `unknown-${code}`;

  return {
    id: 'preview',
    hallId: 'preview',
    version: 0,
    geometryHash: 'preview',
    hall: generated.hall,
    screen: {
      type: generated.screen.type,
      widthM: generated.screen.widthM,
      heightM: generated.screen.heightM,
      bottomElevationM: generated.screen.bottomElevationM,
      curvatureRadiusM: generated.screen.curvatureRadiusM ?? null,
    },
    sections: generated.sections.map((s) => ({
      id: `section-${s.code}`,
      code: s.code,
      name: s.name,
      floorLevel: s.floorLevel,
    })),
    rows: generated.rows.map((r) => ({
      id: `row-${r.label}`,
      sectionId: `section-${r.sectionCode}`,
      label: r.label,
      sortOrder: r.sortOrder,
      floorElevationM: r.floorElevationM,
      zM: r.zM,
    })),
    seats: generated.seats.map((s, i) => ({
      id: `seat-${s.label}`,
      rowId: `row-${s.rowLabel}`,
      sectionId: `section-${s.sectionCode}`,
      categoryId: categoryId(s.category),
      label: s.label,
      number: s.number,
      indexInRow: s.indexInRow,
      segment: s.segment,
      type: s.seatType,
      position: s.position,
      rotationYDeg: s.rotationYDeg,
      widthM: s.widthM,
      depthM: s.depthM,
      eyeHeightM: s.eyeHeightM,
      sellable: s.sellable,
      viewScore: viewScore(metrics[i]!),
      viewMetrics: metrics[i]!,
    })),
    elements: generated.elements.map((e) => ({
      type: e.type,
      box: e.box,
      blocksView: e.blocksView,
    })),
    categories: usedCodes.map((code) => {
      const known = byCode.get(code);
      return known
        ? { id: known.id, code, name: known.name, colorHex: known.colorHex }
        : { id: categoryId(code), code, name: `${code} (unknown)`, colorHex: UNKNOWN_COLOUR };
    }),
  };
}

/**
 * The 2D seat map's model for a preview: every sellable seat "available" (drawn in its
 * category colour), seats not for sale drawn as unavailable, as customers would see them.
 */
export function previewSeatModel(layout: Layout, currency: string): SeatModel {
  const seatMap: SeatMap = {
    showId: 'preview',
    layoutId: layout.id,
    version: 0,
    serverTime: new Date(0).toISOString(),
    seats: layout.seats.filter((s) => s.sellable).map((s) => [s.id, 'A']),
  };
  // The seat map only offers seats with a price; previews have none, so use zero.
  const prices: ShowDetail['prices'] = layout.categories.map((c) => ({
    ...c,
    price: { amountMinor: 0, currency },
  }));
  return buildSeatModel(layout, seatMap, prices);
}
