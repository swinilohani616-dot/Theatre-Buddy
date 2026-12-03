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
}: {
  seat: MapSeat | null;
  open: boolean;
  onOpen: (seat: MapSeat) => void;
}) {
  if (!seat) {
    return (
      <p className="text-sm text-projector-muted">
        Choose a seat on the map to see the screen from it in 3D.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" disabled={open} onClick={() => onOpen(seat)}>
        View from {seat.label}
      </Button>
      <p className="text-sm text-projector-muted">
        See the screen from this seat in 3D, with its distance and viewing angles.
      </p>
    </div>
  );
}
