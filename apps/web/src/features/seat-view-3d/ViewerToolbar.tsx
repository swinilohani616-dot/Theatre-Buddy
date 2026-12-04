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

/** Dark translucent glass, shared by the viewer's floating controls. */
export const GLASS =
  'border border-white/10 bg-[rgba(12,14,18,0.62)] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.8)] backdrop-blur-md backdrop-saturate-150';

function ToolButton({
  children,
  pressed,
  disabled,
  label,
  title,
  onClick,
}: {
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  label?: string;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 @max-md:px-2 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 ease-out focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-35 ${
        pressed
          ? 'bg-bone text-ink'
          : 'text-bone/85 hover:bg-white/10 hover:text-white disabled:hover:bg-transparent'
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
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ICONS = {
  previous: 'M10 3 5 8l5 5',
  next: 'm6 3 5 5-5 5',
  seat: 'M4.5 8.5V4a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 11.5 4v4.5M3 8.5h10v3H3zM4.5 11.5V14M11.5 11.5V14',
  overview: 'M2 5.5 8 2.5l6 3-6 3zM2 9l6 3 6-3M2 12.5l6 3 6-3',
  reset: 'M3 8a5 5 0 1 0 1.6-3.7M3 3v3h3',
  fit: 'M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5l2.5 2.5-2.5 2.5',
  audience:
    'M5.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM1.5 13a4 4 0 0 1 8 0M8.5 10.2A4 4 0 0 1 14.5 13',
  fullscreen: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  exit: 'M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5',
};

const Divider = () => <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-white/12" />;

/**
 * Button text that folds into its icon when the viewer is narrow (it stays the button's
 * accessible name). `primary` labels (the view switch) stay visible down to phone widths.
 */
const Label = ({ children, primary = false }: { children: ReactNode; primary?: boolean }) => (
  <span className={primary ? '@max-md:sr-only' : '@max-4xl:sr-only'}>{children}</span>
);

/**
 * The viewer's controls (docs/05 §6) as one floating bar of dark glass: seat stepping, the
 * seat view / overview switch, camera toggles and full screen. Every control is a labelled
 * button (labels fold into icons on phones); pressed toggles turn bone with ink text.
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
      className={`pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl p-1 text-bone [scrollbar-width:none] ${GLASS}`}
    >
      <ToolButton
        disabled={!previousLabel}
        label={previousLabel ? `Previous seat, ${previousLabel}` : 'Previous seat'}
        onClick={onPrevious}
      >
        <Icon d={ICONS.previous} />
        <Label>Previous</Label>
      </ToolButton>
      <ToolButton
        disabled={!nextLabel}
        label={nextLabel ? `Next seat, ${nextLabel}` : 'Next seat'}
        onClick={onNext}
      >
        <Label>Next</Label>
        <Icon d={ICONS.next} />
      </ToolButton>
      {camera && (
        <>
          <Divider />
          <ToolButton
            pressed={camera.mode === 'seat'}
            disabled={!camera.seatViewAvailable}
            onClick={() => camera.onMode('seat')}
          >
            <Icon d={ICONS.seat} />
            <Label primary>Seat view</Label>
          </ToolButton>
          <ToolButton
            pressed={camera.mode === 'overview'}
            onClick={() => camera.onMode('overview')}
          >
            <Icon d={ICONS.overview} />
            <Label primary>Overview</Label>
          </ToolButton>
          <Divider />
          <ToolButton title="Reset camera" onClick={camera.onReset}>
            <Icon d={ICONS.reset} />
            <Label>Reset camera</Label>
          </ToolButton>
          <ToolButton
            pressed={camera.fitScreen}
            disabled={camera.mode !== 'seat'}
            title="Fit screen"
            onClick={camera.onFitScreen}
          >
            <Icon d={ICONS.fit} />
            <Label>Fit screen</Label>
          </ToolButton>
          <ToolButton
            pressed={camera.showAudience}
            title="Show audience"
            onClick={camera.onShowAudience}
          >
            <Icon d={ICONS.audience} />
            <Label>Show audience</Label>
          </ToolButton>
        </>
      )}
      <Divider />
      <ToolButton
        title={fullscreen.active ? 'Exit full screen' : 'Full screen'}
        onClick={fullscreen.onToggle}
      >
        <Icon d={fullscreen.active ? ICONS.exit : ICONS.fullscreen} />
        <Label>{fullscreen.active ? 'Exit full screen' : 'Full screen'}</Label>
      </ToolButton>
    </div>
  );
}
