/**
 * Zoom and pan as pure functions over an SVG viewBox. Zooming keeps the point under the
 * cursor (or pinch centre) fixed; the view can never drift entirely off the map.
 */

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAX_ZOOM = 6;

/** Current zoom relative to the full map (1 = everything visible). */
export function zoomLevel(view: ViewBox, full: ViewBox): number {
  return full.width / view.width;
}

/** Keeps at least half of the view over the map. */
export function clampView(view: ViewBox, full: ViewBox): ViewBox {
  const width = Math.min(full.width, Math.max(full.width / MAX_ZOOM, view.width));
  const height = (width / full.width) * full.height;
  const x = Math.min(full.x + full.width - width / 2, Math.max(full.x - width / 2, view.x));
  const y = Math.min(full.y + full.height - height / 2, Math.max(full.y - height / 2, view.y));
  if (width >= full.width) return { ...full }; // fully zoomed out: centre the map
  return { x, y, width, height };
}

/** Zooms by `factor` (> 1 zooms in) around `focus`, a point in map coordinates. */
export function zoomAt(
  view: ViewBox,
  full: ViewBox,
  factor: number,
  focus: { x: number; y: number },
): ViewBox {
  const width = Math.min(full.width, Math.max(full.width / MAX_ZOOM, view.width / factor));
  const scale = width / view.width;
  const height = view.height * scale;
  return clampView(
    {
      x: focus.x - (focus.x - view.x) * scale,
      y: focus.y - (focus.y - view.y) * scale,
      width,
      height,
    },
    full,
  );
}

export function panBy(view: ViewBox, full: ViewBox, dx: number, dy: number): ViewBox {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, full);
}

/** Moves the view the least amount needed so that `point` is visible with a margin. */
export function ensureVisible(
  view: ViewBox,
  full: ViewBox,
  point: { x: number; y: number },
  margin: number,
): ViewBox {
  let { x, y } = view;
  if (point.x - margin < x) x = point.x - margin;
  if (point.x + margin > x + view.width) x = point.x + margin - view.width;
  if (point.y - margin < y) y = point.y - margin;
  if (point.y + margin > y + view.height) y = point.y + margin - view.height;
  return clampView({ ...view, x, y }, full);
}
