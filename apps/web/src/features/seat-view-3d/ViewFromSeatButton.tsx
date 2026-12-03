import { Button } from '../../design-system/Button';
import type { MapSeat } from '../seat-map/model';

/**
 * Entry to the 3D view from the 2D map, for the seat last chosen or moved to on the map
 * (or the last selected seat). Shown at every screen size.
 */
export function ViewFromSeatButton({
  seat,
  open,
  onOpen,
  tone = 'paper',
}: {
  seat: MapSeat | null;
  open: boolean;
  onOpen: (seat: MapSeat) => void;
  /** `paper` (default) for the light page; `stage` inside the black stage box. */
  tone?: 'paper' | 'stage';
}) {
  const muted = tone === 'stage' ? 'text-bone-muted' : 'text-ink-muted';
  if (!seat) {
    return (
      <p className={`text-sm ${muted}`}>
        Choose a seat on the map to see the screen from it in 3D.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant={tone === 'stage' ? 'stage' : 'secondary'}
        disabled={open}
        onClick={() => onOpen(seat)}
      >
        View from {seat.label}
      </Button>
      <p className={`text-sm ${muted}`}>
        See the screen from this seat in 3D, with its distance and viewing angles.
      </p>
    </div>
  );
}
