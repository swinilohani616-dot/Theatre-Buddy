import { type RefObject, useCallback, useEffect, useState } from 'react';

/**
 * Full screen for the viewer (docs/05 §6): the Fullscreen API where the browser allows it
 * on an element, otherwise (iOS Safari) a fixed overlay over the whole viewport. Esc
 * leaves either.
 */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [native, setNative] = useState(false);
  const [overlay, setOverlay] = useState(false);

  useEffect(() => {
    const onChange = () => setNative(document.fullscreenElement === ref.current && !!ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);

  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOverlay(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [overlay]);

  // Leaving the page while in full screen must not leave the document stuck in it.
  useEffect(
    () => () => {
      if (document.fullscreenElement && document.fullscreenElement === ref.current) {
        void document.exitFullscreen();
      }
    },
    [ref],
  );

  const toggle = useCallback(() => {
    const element = ref.current;
    if (native) {
      void document.exitFullscreen();
    } else if (overlay) {
      setOverlay(false);
    } else if (element && document.fullscreenEnabled && element.requestFullscreen) {
      element.requestFullscreen().catch(() => setOverlay(true));
    } else {
      setOverlay(true);
    }
  }, [native, overlay, ref]);

  return { active: native || overlay, overlay, toggle };
}
