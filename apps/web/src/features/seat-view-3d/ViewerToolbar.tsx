import type { ReactNode } from 'react';
import type { ViewMode } from './camera/CameraRig';

interface ToolbarProps {
  previousLabel: string | null;
  nextLabel: string | null;
  onPrevious: () => void;
  onNext: () => void;
  /** Null when the 3D view isn't running (fallback diagram): camera controls are hidden. */
  camera: {
    mode: ViewMode;
    seatViewAvailable: boolean;
    onMode: (mode: ViewMode) => void;
    onReset: () => void;
    fitScreen: boolean;
    onFitScreen: () => void;
    showAudience: boolean;
    onShowAudience: () => void;
  } | null;
  fullscreen: { active: boolean; onToggle: () => void };
}

type Shape = 'single' | 'first' | 'middle' | 'last';

const SHAPES: Record<Shape, string> = {
  single: 'rounded-md',
  first: 'rounded-l-md',
  middle: 'rounded-none -ml-px',
  last: 'rounded-r-md -ml-px',
};

function ToolButton({
  children,
  pressed,
  disabled,
  label,
  shape = 'single',
  onClick,
}: {
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  label?: string;
  shape?: Shape;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex min-h-10 items-center gap-1.5 border px-2.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-[120ms] ease-out focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-40 ${SHAPES[shape]} ${
        pressed
          ? 'z-[1] border-signal bg-signal text-ink'
          : 'border-stage-line bg-stage-raised text-bone hover:border-bone-muted hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true">
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ICONS = {
  previous: 'M10 3 5 8l5 5',
  next: 'm6 3 5 5-5 5',
  reset: 'M3 8a5 5 0 1 0 1.6-3.7M3 3v3h3',
  fullscreen: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  exit: 'M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5',
};

/**
 * The viewer's controls (docs/05 §6) on the stage: seat stepping, the seat view / overview
 * switch as one segmented control, camera toggles and full screen. Every control is a
 * labelled button; pressed toggles are signal orange with ink text.
 */
export function ViewerToolbar({
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
  camera,
  fullscreen,
}: ToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="3D view controls"
      className="flex flex-wrap items-center gap-1.5"
    >
      <div className="flex">
        <ToolButton
          shape="first"
          disabled={!previousLabel}
          label={previousLabel ? `Previous seat, ${previousLabel}` : 'Previous seat'}
          onClick={onPrevious}
        >
          <Icon d={ICONS.previous} />
          Previous
        </ToolButton>
        <ToolButton
          shape="last"
          disabled={!nextLabel}
          label={nextLabel ? `Next seat, ${nextLabel}` : 'Next seat'}
          onClick={onNext}
        >
          Next
          <Icon d={ICONS.next} />
        </ToolButton>
      </div>
      {camera && (
        <>
          <div className="flex">
            <ToolButton
              shape="first"
              pressed={camera.mode === 'seat'}
              disabled={!camera.seatViewAvailable}
              onClick={() => camera.onMode('seat')}
            >
              Seat view
            </ToolButton>
            <ToolButton
              shape="last"
              pressed={camera.mode === 'overview'}
              onClick={() => camera.onMode('overview')}
            >
              Overview
            </ToolButton>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <ToolButton onClick={camera.onReset}>
              <Icon d={ICONS.reset} />
              Reset camera
            </ToolButton>
            <ToolButton
              pressed={camera.fitScreen}
              disabled={camera.mode !== 'seat'}
              onClick={camera.onFitScreen}
            >
              Fit screen
            </ToolButton>
            <ToolButton pressed={camera.showAudience} onClick={camera.onShowAudience}>
              Show audience
            </ToolButton>
          </div>
        </>
      )}
      <div className="ml-auto">
        <ToolButton onClick={fullscreen.onToggle}>
          <Icon d={fullscreen.active ? ICONS.exit : ICONS.fullscreen} />
          {fullscreen.active ? 'Exit full screen' : 'Full screen'}
        </ToolButton>
      </div>
    </div>
  );
}
