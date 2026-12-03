import { probeWebGL } from './quality/quality';

/**
 * The 3D chunk (Three.js, React Three Fiber, drei and the scene). Only this dynamic
 * import references it, so Vite splits it out of the main bundle.
 */
export const loadAuditoriumCanvas = () => import('./AuditoriumCanvas');

let prefetched = false;

/**
 * Starts downloading the 3D chunk when the browser is idle after the seat map has drawn
 * (docs/05 §6), so opening the viewer is usually instant. Skipped without WebGL.
 */
export function prefetchSeatView(): void {
  if (prefetched || typeof window.requestIdleCallback !== 'function') return;
  prefetched = true;
  window.requestIdleCallback(
    () => {
      if (probeWebGL().supported) void loadAuditoriumCanvas();
    },
    { timeout: 4000 },
  );
}
