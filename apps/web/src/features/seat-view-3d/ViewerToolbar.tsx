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

function ToolButton({
  children,
  pressed,
  disabled,
  label,
  onClick,
}: {
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  label?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md border px-3 py-2 text-sm font-semibold transition-colors duration-[120ms] ease-out disabled:cursor-not-allowed disabled:opacity-50 ${
        pressed
          ? 'border-aisle bg-aisle text-house-950'
          : 'border-house-600 bg-house-800 text-projector hover:border-projector-muted'
      }`}
    >
      {children}
    </button>
  );
}

/** The viewer's controls (docs/05 §6). Every control is a labelled button. */
export function ViewerToolbar({
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
  camera,
  fullscreen,
}: ToolbarProps) {
  return (
    <div role="toolbar" aria-label="3D view controls" className="flex flex-wrap items-center gap-2">
      <div className="flex gap-2">
        <ToolButton
          disabled={!previousLabel}
          label={previousLabel ? `Previous seat, ${previousLabel}` : 'Previous seat'}
          onClick={onPrevious}
        >
          Previous seat
        </ToolButton>
        <ToolButton
          disabled={!nextLabel}
          label={nextLabel ? `Next seat, ${nextLabel}` : 'Next seat'}
          onClick={onNext}
        >
          Next seat
        </ToolButton>
      </div>
      {camera && (
        <div className="flex flex-wrap gap-2">
          <ToolButton
            pressed={camera.mode === 'seat'}
            disabled={!camera.seatViewAvailable}
            onClick={() => camera.onMode('seat')}
          >
            Seat view
          </ToolButton>
          <ToolButton
            pressed={camera.mode === 'overview'}
            onClick={() => camera.onMode('overview')}
          >
            Overview
          </ToolButton>
          <ToolButton onClick={camera.onReset}>Reset camera</ToolButton>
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
      )}
      <div className="ml-auto">
        <ToolButton onClick={fullscreen.onToggle}>
          {fullscreen.active ? 'Exit full screen' : 'Full screen'}
        </ToolButton>
      </div>
    </div>
  );
}
