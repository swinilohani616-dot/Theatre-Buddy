import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { probeWebGL } from '../seat-view-3d/quality/quality';
import { FakeCursor, type Point } from './FakeCursor';
import { INTRO_PICK, INTRO_TIMING as T } from './intro-config';
import { takenSeatIds } from './intro-hall';
import { atLeast, PHASE_START, type Phase } from './intro-phase';
import type { RigMode } from './CameraRig';
import type { ScreenRect } from './IntroTheaterScene';
import { LightField } from './LightField';
import { SeatMapCard, type CardTarget } from './SeatMapCard';

/** The 3D cinema: its own chunk (three.js and the scene), fetched as soon as the intro mounts. */
const loadScene = () => import('./IntroTheaterScene');
const IntroTheaterScene = lazy(loadScene);

const EASE = [0.22, 1, 0.36, 1] as const;

type Word = { text: string; italic?: boolean };
const LINES: Word[][] = [
  [{ text: 'Beyond' }, { text: 'the' }, { text: 'Screen.', italic: true }],
  [{ text: 'Into' }, { text: 'the' }, { text: 'Experience.', italic: true }],
];
const HEADLINE = 'Beyond the Screen. Into the Experience.';
const SUBLINE = 'Discover your perfect seat. Experience your cinema before the movie begins.';

const word: Variants = {
  hidden: { y: '110%' },
  shown: (i: number) => ({
    y: '0%',
    transition: { duration: 0.9, ease: EASE, delay: (i * T.headlineStagger) / 1000 },
  }),
};

function Corner({ className }: { className: string }) {
  return <span aria-hidden="true" className={`absolute z-20 size-5 border-gold/45 ${className}`} />;
}

/**
 * The "Cinema Seat Preview" intro (docs: features/intro). It auto-plays in about 6.5 s:
 * a booking card where a cursor picks two seats and presses Preview; the card's seat map
 * cross-fades into the 3D cinema, the camera flies down into the seats, and the headline
 * appears on the cinema screen with the way in. Any click or key skips to that end state;
 * "Skip intro" goes straight to the site. Reduced motion shows the end state, still.
 * Without WebGL (or if the 3D chunk is too slow) the card fades and the headline shows alone.
 */
export function IntroSequence({ onEnter }: { onEnter: () => void }) {
  const reducedMotion = useReducedMotion() ?? false;
  const webgl = useMemo(() => probeWebGL().supported, []);
  const taken = useMemo(() => takenSeatIds(), []);

  const [phase, setPhase] = useState<Phase>(reducedMotion ? 'done' : 'card');
  const [fallback, setFallback] = useState(!webgl);
  const [sceneReady, setSceneReady] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [screen, setScreen] = useState<ScreenRect | null>(null);
  const [clicks, setClicks] = useState(0);
  const [cursorAt, setCursorAt] = useState<Point | null>(null);
  /** Jumped to the end (a click or key, or reduced motion): no camera flight. */
  const [skipped, setSkipped] = useState(reducedMotion);

  const root = useRef<HTMLElement>(null);
  const targets = useRef<Record<CardTarget, HTMLElement | null>>({
    seat0: null,
    seat1: null,
    preview: null,
  });
  const onTarget = useCallback((target: CardTarget, element: HTMLElement | null) => {
    targets.current[target] = element;
  }, []);
  const [tooltipAt, setTooltipAt] = useState<Point | null>(null);
  // The intro covers the viewport; its size places the cursor's entry and the headline.
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const timers = useRef<number[]>([]);
  const script = useRef({ alive: true });
  const readyWaiters = useRef<((ok: boolean) => void)[]>([]);
  const sceneReadyRef = useRef(false);
  useEffect(() => {
    sceneReadyRef.current = sceneReady;
  }, [sceneReady]);

  // Fetch the 3D chunk at once, so it is ready by the time Preview is pressed.
  useEffect(() => {
    if (webgl) void loadScene().catch(() => setFallback(true));
  }, [webgl]);

  const onSceneReady = useCallback(() => {
    setSceneReady(true);
    readyWaiters.current.splice(0).forEach((resolve) => resolve(true));
  }, []);

  const stopScript = useCallback(() => {
    script.current.alive = false;
    timers.current.splice(0).forEach((id) => window.clearTimeout(id));
    readyWaiters.current.splice(0).forEach((resolve) => resolve(false));
  }, []);

  // The timeline (intro-config.ts). The 3D steps start when the scene is ready.
  useEffect(() => {
    if (reducedMotion) return;
    const run = { alive: true };
    script.current = run;
    const pending = timers.current;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => timers.current.push(window.setTimeout(resolve, ms)));
    const go = (next: Phase) => run.alive && setPhase(next);
    let clock = 0;
    const until = async (at: number) => {
      await wait(Math.max(0, at - clock));
      clock = at;
    };

    void (async () => {
      for (const step of ['cursor', 'hover', 'selected', 'toPreview', 'press'] as const) {
        await until(PHASE_START[step]);
        go(step);
      }
      await until(PHASE_START.crossfade);
      if (!run.alive) return;
      const ok =
        webgl &&
        (sceneReadyRef.current ||
          (await new Promise<boolean>((resolve) => {
            readyWaiters.current.push(resolve);
            timers.current.push(window.setTimeout(() => resolve(false), T.sceneTimeout));
          })));
      if (!run.alive) return;
      if (!ok) {
        setFallback(true);
        go('reveal');
        await wait(T.done - T.reveal);
        go('done');
        return;
      }
      // Re-base the clock: the 3D steps follow the cross-fade, however long the wait was.
      clock = PHASE_START.crossfade;
      go('crossfade');
      for (const step of ['flight', 'reveal', 'done'] as const) {
        await until(PHASE_START[step]);
        go(step);
      }
    })();
    return () => {
      run.alive = false;
      pending.splice(0).forEach((id) => window.clearTimeout(id));
    };
  }, [reducedMotion, webgl]);

  /** Any click or key during the sequence jumps to the end state. */
  const skipToEnd = useCallback(() => {
    if (atLeast(phase, 'done')) return;
    stopScript();
    if (!webgl) setFallback(true);
    setSkipped(true);
    setPhase('done');
  }, [phase, stopScript, webgl]);

  // At the end without a 3D scene yet (skipped early, slow network): give it the same grace
  // as the timeline does, then settle for the 2D ending.
  useEffect(() => {
    if (!atLeast(phase, 'done') || fallback || sceneReady || !webgl) return;
    const id = window.setTimeout(() => setFallback(true), T.sceneTimeout);
    return () => window.clearTimeout(id);
  }, [phase, fallback, sceneReady, webgl]);

  useEffect(() => {
    if (atLeast(phase, 'done')) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || event.key === 'Shift') return; // let people reach "Skip intro"
      skipToEnd();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, skipToEnd]);

  // The cursor's targets, measured on the card when it needs them.
  const measure = useCallback((el: HTMLElement | null | undefined, dx = 0, dy = 0) => {
    const box = root.current?.getBoundingClientRect();
    if (!el || !box) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - box.left + dx, y: r.top + r.height / 2 - box.top + dy };
  }, []);
  useEffect(() => {
    const { seat0, seat1, preview } = targets.current;
    if (phase === 'cursor') {
      const [a, b] = [measure(seat0), measure(seat1)];
      if (a && b) setCursorAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 4 });
    } else if (phase === 'hover') {
      const [a, b] = [measure(seat0, 0, -26), measure(seat1, 0, -26)];
      if (a && b) setTooltipAt({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) });
    } else if (phase === 'selected' || phase === 'press') {
      setClicks((n) => n + 1);
    }
    if (phase === 'toPreview') {
      setTooltipAt(null);
      setCursorAt(measure(preview, -10, 2));
    }
  }, [phase, measure]);

  const leaving = phase === 'leaving';
  const enter = () => {
    if (leaving) return;
    stopScript();
    setPhase('leaving');
    const after = fallback || !sceneReady ? T.fadeToBlack : Math.max(T.pushDuration, T.fadeToBlack);
    timers.current.push(window.setTimeout(onEnter, reducedMotion ? 0 : after));
  };

  const show3D = webgl && !fallback && sceneReady && atLeast(phase, 'crossfade');
  const cardVisible = !atLeast(phase, 'reveal');
  const headlineVisible = atLeast(phase, 'reveal') && (fallback || !webgl || (arrived && screen));
  const ctaVisible = atLeast(phase, 'done');
  // Top-down until the flight; flying until the seat (or seated at once when skipped).
  const rigMode: RigMode = leaving
    ? 'push'
    : !atLeast(phase, 'flight')
      ? 'top'
      : arrived || skipped
        ? 'seat'
        : 'fly';

  // The headline sits on the projected screen (clamped to the page); without 3D, centred.
  const vw = viewport.w;
  const headlineBox = useMemo(() => {
    if (!screen || fallback || !webgl) return null;
    const left = Math.max(16, screen.left);
    const right = Math.min(vw - 16, screen.left + screen.width);
    return {
      left,
      top: screen.top,
      width: Math.max(0, right - left),
      height: screen.height,
      // Two lines of about 10 em must fit; on wide screens keep it to the picture's scale.
      font: Math.max(24, Math.min(104, (right - left) / (right - left < 600 ? 10.5 : 14.5))),
    };
  }, [screen, fallback, webgl, vw]);

  return (
    <motion.section
      ref={root}
      aria-label="Welcome to Theatre Buddy"
      data-phase={phase}
      data-ending={fallback || !webgl ? '2d' : '3d'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.6, ease: 'easeOut' } }}
      transition={{ duration: 0.5 }}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest('button')) skipToEnd();
      }}
      className="fixed inset-0 z-[60] overflow-hidden bg-[#0b0a09] text-ink"
    >
      {/* The page's atmosphere: gold smoke, haze and grain. */}
      <div className="pointer-events-none absolute inset-0">
        <LightField pointer={NO_POINTER} reducedMotion={reducedMotion || show3D} />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_45%,rgb(197_160_89/0.10),transparent_70%)]"
      />

      {/* The 3D cinema, cross-fading in behind the card. */}
      {webgl && !fallback && (
        <motion.div
          className="absolute inset-0"
          initial={false}
          animate={{ opacity: show3D ? 1 : 0 }}
          transition={{ duration: T.crossfadeDuration / 1000, ease: 'easeOut' }}
        >
          <Suspense fallback={null}>
            <IntroTheaterScene
              mode={rigMode}
              running={show3D && !reducedMotion}
              reducedMotion={reducedMotion}
              flightMs={T.flightDuration}
              pushMs={T.pushDuration}
              onReady={onSceneReady}
              onArrive={() => setArrived(true)}
              onScreenRect={setScreen}
            />
          </Suspense>
        </motion.div>
      )}

      <div
        aria-hidden="true"
        className="grain pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgb(0_0_0/0.7)_100%)]"
      />

      {/* Frame marks, brand and Skip. */}
      <Corner className="top-6 left-6 border-t border-l sm:top-8 sm:left-8" />
      <Corner className="top-6 right-6 border-t border-r sm:top-8 sm:right-8" />
      <Corner className="bottom-6 left-6 border-b border-l sm:bottom-8 sm:left-8" />
      <Corner className="right-6 bottom-6 border-r border-b sm:right-8 sm:bottom-8" />
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-center gap-3 px-16 pt-10 sm:pt-12">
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
      </header>
      {!atLeast(phase, 'done') && (
        <button
          type="button"
          onClick={onEnter}
          className="absolute bottom-10 left-1/2 z-30 -translate-x-1/2 rounded-sm px-2 py-1 font-ui text-xs text-ink-muted underline-offset-4 transition-colors hover:text-gold-soft hover:underline sm:top-11 sm:right-16 sm:bottom-auto sm:left-auto sm:translate-x-0"
        >
          Skip intro
        </button>
      )}

      {/* Steps 1–3: the booking card and the cursor. */}
      <div className="absolute inset-0 z-10 flex items-center justify-center px-4 pt-16 pb-10">
        <AnimatePresence>
          {cardVisible && (
            <SeatMapCard
              key="card"
              phase={phase}
              taken={taken}
              onTarget={onTarget}
              gridHidden={show3D}
            />
          )}
        </AnimatePresence>
      </div>
      <FakeCursor
        at={cursorAt}
        from={{ x: viewport.w * 0.8, y: viewport.h * 0.95 }}
        visible={atLeast(phase, 'cursor') && !atLeast(phase, 'crossfade')}
        clickKey={clicks}
        glideMs={phase === 'toPreview' ? T.previewPress - T.cursorToPreview : T.cursorToSeats}
      />

      {/* "Row F · 7–8" above the picked seats while the cursor hovers them. */}
      <AnimatePresence>
        {tooltipAt && (
          <motion.span
            aria-hidden="true"
            key="tooltip"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            transition={{ duration: 0.25, ease: EASE }}
            style={{ left: tooltipAt.x, top: tooltipAt.y }}
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold/40 bg-[#1c1916] px-2.5 py-1 font-ui text-[0.6875rem] whitespace-nowrap text-gold-soft shadow-lg"
          >
            Row {INTRO_PICK.row} · {INTRO_PICK.seats[0]}–{INTRO_PICK.seats[1]}
          </motion.span>
        )}
      </AnimatePresence>

      {/* Step 5: the headline on the screen, then the way in. */}
      <div className="pointer-events-none absolute inset-0 z-20">
        <div
          className={`absolute flex items-center justify-center px-4 text-center ${
            headlineBox ? '' : 'inset-x-0 top-[24%] sm:top-[28%]'
          }`}
          style={
            headlineBox
              ? {
                  left: headlineBox.left,
                  top: headlineBox.top,
                  width: headlineBox.width,
                  height: headlineBox.height,
                }
              : undefined
          }
        >
          <motion.h1
            aria-label={HEADLINE}
            initial="hidden"
            animate={headlineVisible ? 'shown' : 'hidden'}
            style={headlineBox ? { fontSize: headlineBox.font } : undefined}
            className={`font-ui leading-[1.02] font-light tracking-[-0.035em] text-ink ${
              headlineBox ? '' : 'text-[2.125rem] sm:text-6xl lg:text-7xl'
            } ${headlineVisible ? '' : 'invisible'}`}
          >
            {(() => {
              let i = 0;
              return LINES.map((line, li) => (
                <span key={li} aria-hidden="true" className="block whitespace-nowrap">
                  {line.map((w, wi) => {
                    const index = i++;
                    return (
                      <span key={wi}>
                        <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
                          <motion.span
                            custom={index}
                            variants={reducedMotion ? undefined : word}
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
              ));
            })()}
          </motion.h1>
        </div>

        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center bg-[linear-gradient(0deg,rgb(11_10_9/0.92)_30%,transparent)] px-6 pt-24 pb-[max(9vh,3.5rem)] text-center">
          <motion.p
            initial={false}
            animate={{ opacity: ctaVisible ? 1 : 0, y: ctaVisible ? 0 : 14 }}
            transition={{ duration: 0.7, ease: EASE }}
            className="max-w-md font-sans text-base text-pretty text-ink-muted sm:max-w-lg sm:text-lg"
          >
            {SUBLINE}
          </motion.p>
          <motion.div
            initial={false}
            animate={{ opacity: ctaVisible ? 1 : 0, y: ctaVisible ? 0 : 14 }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.12 }}
            className="mt-8 sm:mt-10"
          >
            <motion.button
              type="button"
              tabIndex={ctaVisible ? 0 : -1}
              aria-hidden={ctaVisible ? undefined : true}
              disabled={leaving}
              onClick={enter}
              whileHover={reducedMotion ? undefined : { y: -3 }}
              whileTap={{ y: 0, scale: 0.985 }}
              transition={{ type: 'spring', stiffness: 380, damping: 26 }}
              className={`relative inline-flex min-h-14 items-center justify-center bg-gold px-10 font-ui text-[0.8125rem] font-semibold tracking-[0.28em] text-night transition-[background-color,box-shadow] duration-500 hover:bg-gold-soft hover:shadow-[0_18px_50px_-12px_rgb(197_160_89/0.65),0_0_0_1px_rgb(232_208_163/0.6)] focus-visible:outline-offset-4 sm:min-h-16 sm:px-14 ${
                ctaVisible ? 'pointer-events-auto' : ''
              }`}
            >
              ENTER THE EXPERIENCE
            </motion.button>
          </motion.div>
        </div>
      </div>

      {/* Into the screen: fade to black before the site appears. */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-40 bg-black"
        initial={false}
        animate={{ opacity: leaving ? 1 : 0 }}
        transition={{ duration: T.fadeToBlack / 1000, ease: 'easeIn', delay: fallback ? 0 : 0.15 }}
      />
    </motion.section>
  );
}

/** The intro's background no longer follows the cursor (the demo cursor is the star). */
const NO_POINTER = { current: { x: 0, y: 0 } };
