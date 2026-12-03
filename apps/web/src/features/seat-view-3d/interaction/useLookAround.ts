import { useThree } from '@react-three/fiber';
import { type RefObject, useEffect } from 'react';
import type { PerspectiveCamera } from 'three';
import { dragLook, type Look } from '../camera/constraints';

/**
 * Drag to look around from the seat. Only the look direction changes (the camera stays at
 * the eye); limits are applied by `dragLook`.
 */
export function useLookAround({
  enabled,
  look,
  basePitch,
  onChange,
}: {
  enabled: boolean;
  look: RefObject<Look>;
  basePitch: number;
  onChange: () => void;
}) {
  const get = useThree((state) => state.get);
  useEffect(() => {
    if (!enabled) return;
    const element = get().gl.domElement;
    let last: { x: number; y: number; id: number } | null = null;
    const down = (event: PointerEvent) => {
      last = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };
    const move = (event: PointerEvent) => {
      if (!last || event.pointerId !== last.id) return;
      look.current = dragLook(
        look.current,
        event.clientX - last.x,
        event.clientY - last.y,
        element.clientHeight,
        (get().camera as PerspectiveCamera).fov,
        basePitch,
      );
      last = { x: event.clientX, y: event.clientY, id: event.pointerId };
      onChange();
    };
    const up = () => {
      last = null;
    };
    element.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    element.style.cursor = 'grab';
    return () => {
      element.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      element.style.cursor = '';
    };
  }, [enabled, look, basePitch, get, onChange]);
}
