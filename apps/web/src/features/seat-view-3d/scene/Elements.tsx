import { useLayoutEffect, useMemo } from 'react';
import { BoxGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ElementBox } from './scene-data';
import { SCENE_COLOURS } from './seat-instances';

/** Pillars, railings and balcony edges as boxes, merged into one draw call. */
export function Elements({ elements }: { elements: ElementBox[] }) {
  const geometry = useMemo(() => {
    if (elements.length === 0) return null;
    const boxes = elements.map((e) =>
      new BoxGeometry(e.size.x, e.size.y, e.size.z).translate(e.centre.x, e.centre.y, e.centre.z),
    );
    const merged = mergeGeometries(boxes);
    for (const box of boxes) box.dispose();
    return merged;
  }, [elements]);
  useLayoutEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} raycast={() => null}>
      <meshStandardMaterial color={SCENE_COLOURS.house500} roughness={0.9} />
    </mesh>
  );
}
