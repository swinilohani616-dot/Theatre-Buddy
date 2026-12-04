import { useEffect, useRef } from 'react';

/**
 * The intro's atmosphere on a single 2D canvas: slow golden light trails behind the headline
 * and drifting dust in the projector light. Independent of the 3D auditorium (no three.js).
 *
 * Cheap by design: no blur filters, device-pixel ratio capped, fewer particles on small
 * screens, paused while the tab is hidden, and a single still frame for reduced motion.
 * `pointer` (−1…1 on each axis, eased by the caller) adds a little parallax by depth.
 */

const GOLD = '197, 160, 89';
const GOLD_SOFT = '232, 208, 163';

interface Trail {
  base: number; // vertical position, share of height
  amp: number; // share of height
  freq: number; // waves across the width
  speed: number;
  phase: number;
  width: number;
  alpha: number;
  depth: number; // parallax strength
  comet: number; // speed of the travelling highlight
}

const TRAILS: Trail[] = [
  {
    base: 0.42,
    amp: 0.07,
    freq: 1.1,
    speed: 0.12,
    phase: 0,
    width: 1.2,
    alpha: 0.55,
    depth: 14,
    comet: 0.05,
  },
  {
    base: 0.5,
    amp: 0.1,
    freq: 0.8,
    speed: -0.09,
    phase: 1.7,
    width: 0.9,
    alpha: 0.4,
    depth: 22,
    comet: 0.035,
  },
  {
    base: 0.58,
    amp: 0.06,
    freq: 1.5,
    speed: 0.07,
    phase: 3.1,
    width: 0.7,
    alpha: 0.3,
    depth: 30,
    comet: 0.06,
  },
  {
    base: 0.36,
    amp: 0.05,
    freq: 1.9,
    speed: -0.06,
    phase: 4.4,
    width: 0.6,
    alpha: 0.22,
    depth: 8,
    comet: 0.045,
  },
  {
    base: 0.64,
    amp: 0.09,
    freq: 0.6,
    speed: 0.05,
    phase: 5.2,
    width: 1.4,
    alpha: 0.18,
    depth: 36,
    comet: 0.025,
  },
];

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  depth: number;
}

function makeParticles(count: number, w: number, h: number): Particle[] {
  return Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: 0.4 + Math.random() * 1.3,
    vy: 4 + Math.random() * 12, // px per second, upwards
    sway: 6 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
    depth: 4 + Math.random() * 26,
  }));
}

export function LightField({
  pointer,
  reducedMotion,
  className = '',
}: {
  pointer: { current: { x: number; y: number } };
  reducedMotion: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let particles: Particle[] = [];
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      w = canvas!.clientWidth;
      h = canvas!.clientHeight;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = makeParticles(w < 640 ? 36 : 80, w, h);
    }
    resize();

    function trailY(trail: Trail, x: number, t: number, offsetY: number) {
      const k = (trail.freq * Math.PI * 2) / w;
      return (
        trail.base * h +
        offsetY +
        trail.amp * h * Math.sin(x * k + t * trail.speed * 6 + trail.phase) +
        trail.amp * h * 0.35 * Math.sin(x * k * 2.3 - t * trail.speed * 4 + trail.phase * 0.5)
      );
    }

    function draw(t: number) {
      const px = pointer.current.x;
      const py = pointer.current.y;
      ctx!.clearRect(0, 0, w, h);
      ctx!.globalCompositeOperation = 'lighter';

      for (const trail of TRAILS) {
        const ox = -px * trail.depth;
        const oy = -py * trail.depth * 0.6;
        const path = new Path2D();
        for (let x = -40; x <= w + 40; x += 14) {
          const y = trailY(trail, x, t, oy);
          if (x === -40) path.moveTo(x + ox, y);
          else path.lineTo(x + ox, y);
        }
        // A wide, faint halo and a fine core: reads as light without a blur filter.
        const fade = ctx!.createLinearGradient(0, 0, w, 0);
        fade.addColorStop(0, `rgba(${GOLD}, 0)`);
        fade.addColorStop(0.5, `rgba(${GOLD}, ${trail.alpha * 0.14})`);
        fade.addColorStop(1, `rgba(${GOLD}, 0)`);
        ctx!.strokeStyle = fade;
        ctx!.lineWidth = trail.width * 9;
        ctx!.stroke(path);

        // The travelling highlight: a soft-gold comet gliding along the trail.
        const p = ((t * trail.comet + trail.phase / 7) % 1.6) - 0.3;
        const core = ctx!.createLinearGradient(0, 0, w, 0);
        const stop = (v: number) => Math.min(1, Math.max(0, v));
        core.addColorStop(0, `rgba(${GOLD}, ${trail.alpha * 0.25})`);
        core.addColorStop(stop(p - 0.18), `rgba(${GOLD}, ${trail.alpha * 0.25})`);
        core.addColorStop(stop(p), `rgba(${GOLD_SOFT}, ${trail.alpha})`);
        core.addColorStop(stop(p + 0.18), `rgba(${GOLD}, ${trail.alpha * 0.25})`);
        core.addColorStop(1, `rgba(${GOLD}, 0)`);
        ctx!.strokeStyle = core;
        ctx!.lineWidth = trail.width;
        ctx!.stroke(path);
      }

      for (const dot of particles) {
        const x = dot.x + Math.sin(t * 0.4 + dot.phase) * dot.sway - px * dot.depth;
        const y = dot.y - py * dot.depth;
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.6 + dot.phase));
        ctx!.fillStyle = `rgba(${GOLD_SOFT}, ${0.08 + 0.32 * twinkle * (dot.r / 1.7)})`;
        ctx!.beginPath();
        ctx!.arc(x, y, dot.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.globalCompositeOperation = 'source-over';
    }

    if (reducedMotion) {
      draw(12);
      const onResize = () => {
        resize();
        draw(12);
      };
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }

    let frame = 0;
    let last = performance.now();
    let t = 0;
    function tick(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!document.hidden) {
        t += dt;
        for (const dot of particles) {
          dot.y -= dot.vy * dt;
          if (dot.y < -10) {
            dot.y = h + 10;
            dot.x = Math.random() * w;
          }
        }
        draw(t);
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [pointer, reducedMotion]);

  return <canvas ref={ref} aria-hidden="true" className={`h-full w-full ${className}`} />;
}
