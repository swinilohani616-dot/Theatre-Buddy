import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type Variants,
} from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { LightField } from './LightField';

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Variant labels shared by the whole intro: `hidden` → `shown` on arrival, `leave` when the
 * visitor enters. Children inherit the labels from the section, so one state drives the
 * entrance sequence and the exit sequence.
 */
const frame: Variants = {
  hidden: { opacity: 0 },
  shown: {
    opacity: 1,
    clipPath: 'inset(0% 0% 0% 0%)',
    transition: { duration: 0.8, ease: 'easeOut', staggerChildren: 0.09, delayChildren: 0.35 },
  },
  // The frame closes onto the projector line, revealing the site above and below it.
  leave: {
    clipPath: 'inset(50% 0% 50% 0%)',
    transition: { delay: 0.75, duration: 0.95, ease: [0.65, 0, 0.35, 1] },
  },
};

const rise: Variants = {
  hidden: { opacity: 0, y: 22 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.9, ease: EASE } },
  leave: { opacity: 0, y: -12, transition: { duration: 0.45, ease: 'easeIn' } },
};

const word: Variants = {
  hidden: { y: '110%' },
  shown: (i: number) => ({
    y: '0%',
    transition: { duration: 1.1, ease: EASE, delay: 0.2 + i * 0.07 },
  }),
  leave: { y: '0%' },
};

const headlineBlock: Variants = {
  hidden: {},
  shown: {},
  leave: {
    opacity: 0,
    scale: 1.05,
    filter: 'blur(8px)',
    transition: { duration: 0.6, ease: 'easeIn' },
  },
};

const beam: Variants = {
  hidden: { scaleX: 0, opacity: 0 },
  shown: { scaleX: 0, opacity: 0 },
  leave: {
    scaleX: [0, 1, 1],
    opacity: [0, 1, 0],
    transition: { duration: 1.7, times: [0, 0.4, 1], ease: EASE, delay: 0.2 },
  },
};

const atmosphere: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { duration: 2.4, ease: 'easeOut' } },
  leave: { opacity: 0, transition: { duration: 0.7 } },
};

type Word = { text: string; italic?: boolean };
const LINES: Word[][] = [
  [{ text: 'Beyond' }, { text: 'the' }, { text: 'Screen.', italic: true }],
  [{ text: 'Into' }, { text: 'the' }, { text: 'Experience.', italic: true }],
];

function Corner({ className }: { className: string }) {
  return (
    <motion.span
      variants={atmosphere}
      aria-hidden="true"
      className={`absolute size-5 border-gold/45 ${className}`}
    />
  );
}

/**
 * The animated introduction: Theatre Buddy's entry experience. A full-screen night hero with
 * golden light trails, drifting dust, a cursor-following glow and gentle parallax, and one
 * action. "Enter the experience" plays the exit sequence and hands over to the site.
 */
export function IntroExperience({ onEnter }: { onEnter: () => void }) {
  const reducedMotion = useReducedMotion() ?? false;
  const [leaving, setLeaving] = useState(false);

  // Pointer position, −1…1 on each axis, eased by springs. The canvas reads it every frame.
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 40, damping: 18, mass: 1 });
  const sy = useSpring(my, { stiffness: 40, damping: 18, mass: 1 });
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const ux = sx.on('change', (v) => (pointer.current.x = v));
    const uy = sy.on('change', (v) => (pointer.current.y = v));
    return () => {
      ux();
      uy();
    };
  }, [sx, sy]);

  // The glow follows the cursor; the headline drifts a few pixels against it.
  const glow = useTransform(
    [sx, sy],
    ([x = 0, y = 0]: number[]) =>
      `radial-gradient(600px circle at ${50 + x * 32}% ${46 + y * 26}%, rgb(232 208 163 / 0.07), transparent 60%)`,
  );
  const textX = useTransform(sx, (v) => v * -7);
  const textY = useTransform(sy, (v) => v * -5);

  useEffect(() => {
    if (reducedMotion) return;
    function onMove(event: PointerEvent) {
      mx.set((event.clientX / window.innerWidth) * 2 - 1);
      my.set((event.clientY / window.innerHeight) * 2 - 1);
    }
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [mx, my, reducedMotion]);

  let wordIndex = 0;

  return (
    <motion.section
      aria-label="Welcome to Theatre Buddy"
      variants={frame}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-canvas text-ink"
    >
      {/* Atmosphere: light field, the projector haze and the cursor glow. */}
      <motion.div variants={atmosphere} className="pointer-events-none absolute inset-0">
        <LightField pointer={pointer} reducedMotion={reducedMotion} />
      </motion.div>
      <motion.div
        aria-hidden="true"
        variants={atmosphere}
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_45%,rgb(197_160_89/0.10),transparent_70%)]"
      />
      <motion.div
        aria-hidden="true"
        variants={atmosphere}
        style={{ background: glow }}
        className="pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgb(0_0_0/0.75)_100%)]"
      />
      <div aria-hidden="true" className="grain pointer-events-none absolute inset-0" />

      {/* Cinematic frame marks. */}
      <Corner className="top-6 left-6 border-t border-l sm:top-8 sm:left-8" />
      <Corner className="top-6 right-6 border-t border-r sm:top-8 sm:right-8" />
      <Corner className="bottom-6 left-6 border-b border-l sm:bottom-8 sm:left-8" />
      <Corner className="right-6 bottom-6 border-r border-b sm:right-8 sm:bottom-8" />

      {/* Brand. */}
      <motion.header
        variants={rise}
        className="relative z-10 flex items-center justify-center gap-3 px-6 pt-12 sm:pt-14"
      >
        <svg viewBox="0 0 28 16" className="h-3 w-auto" aria-hidden="true">
          <path
            d="M2 13.5Q14 1 26 13.5"
            fill="none"
            stroke="var(--color-gold)"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <circle cx="14" cy="13.5" r="1.6" fill="var(--color-gold-soft)" />
        </svg>
        <span className="font-ui text-xs font-medium tracking-[0.42em] text-ink">
          THEATRE BUDDY
        </span>
      </motion.header>

      {/* The hero composition. */}
      <motion.div
        style={reducedMotion ? undefined : { x: textX, y: textY }}
        className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 pb-16 text-center"
      >
        <motion.p
          variants={rise}
          className="flex items-center gap-4 font-ui text-[0.625rem] font-medium tracking-[0.28em] whitespace-nowrap text-gold sm:text-xs sm:tracking-[0.38em]"
        >
          <span aria-hidden="true" className="hidden h-px w-14 bg-gold/50 sm:block" />
          A NEW WAY TO EXPERIENCE CINEMA
          <span aria-hidden="true" className="hidden h-px w-14 bg-gold/50 sm:block" />
        </motion.p>

        <motion.h1
          variants={headlineBlock}
          aria-label="Beyond the Screen. Into the Experience."
          className="mt-8 font-ui text-[2.125rem] leading-[1.04] font-light tracking-[-0.035em] text-ink sm:mt-10 sm:text-7xl lg:text-[6.5rem]"
        >
          {LINES.map((line, li) => (
            <span key={li} aria-hidden="true" className="block">
              {line.map((w, wi) => {
                const i = wordIndex++;
                return (
                  <span key={wi}>
                    <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
                      <motion.span
                        custom={i}
                        variants={word}
                        className={`inline-block ${
                          w.italic
                            ? 'bg-[linear-gradient(100deg,var(--color-gold-soft)_10%,var(--color-gold)_55%,var(--color-gold-soft)_95%)] bg-clip-text pr-[0.06em] font-display text-[1.12em] font-normal tracking-[-0.01em] text-transparent italic'
                            : ''
                        }`}
                      >
                        {w.text}
                      </motion.span>
                    </span>
                    {wi < line.length - 1 ? ' ' : ''}
                  </span>
                );
              })}
            </span>
          ))}
        </motion.h1>

        <motion.p
          variants={rise}
          className="mt-8 max-w-md text-base text-pretty text-ink-muted sm:mt-10 sm:max-w-lg sm:text-lg"
        >
          Discover your perfect seat. Experience your cinema before the movie begins.
        </motion.p>

        <motion.div variants={rise} className="mt-12 sm:mt-14">
          <motion.button
            type="button"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              onEnter();
            }}
            whileHover={reducedMotion ? undefined : { y: -3 }}
            whileTap={{ y: 0, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
            className="relative inline-flex min-h-14 items-center justify-center bg-gold px-10 font-ui text-[0.8125rem] font-semibold tracking-[0.28em] text-night shadow-[0_0_0_0_rgb(197_160_89/0)] transition-[background-color,box-shadow] duration-500 hover:bg-gold-soft hover:shadow-[0_18px_50px_-12px_rgb(197_160_89/0.65),0_0_0_1px_rgb(232_208_163/0.6)] focus-visible:outline-offset-4 sm:min-h-16 sm:px-14"
          >
            ENTER THE EXPERIENCE
          </motion.button>
        </motion.div>
      </motion.div>

      {/* The projector line the frame closes onto when the visitor enters. */}
      <motion.div
        aria-hidden="true"
        variants={beam}
        className="pointer-events-none absolute inset-x-0 top-1/2 z-20 h-px origin-center bg-[linear-gradient(90deg,transparent,var(--color-gold)_20%,var(--color-gold-soft)_50%,var(--color-gold)_80%,transparent)] shadow-[0_0_24px_2px_rgb(197_160_89/0.6)]"
      />
    </motion.section>
  );
}
