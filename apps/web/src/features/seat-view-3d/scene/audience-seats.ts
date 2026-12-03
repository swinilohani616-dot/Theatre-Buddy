import type { MapSeatState } from '../../seat-map/model';

/**
 * Who sits in the hall when "Show audience" is on (docs/05 §6). People are drawn in the
 * seats other customers have booked or are holding, so you see whose head will be in front
 * of you. When nobody has booked yet, the preview fills every seat instead: the worst case
 * the "could be hidden" measure assumes. Your own seats and the seat you are viewing from
 * stay empty. Pure, so it is unit tested; the scene draws one instance per returned seat.
 */

export interface AudienceInput {
  /** Drawable seats in scene order. */
  seatIds: readonly string[];
  stateOf: (seatId: string) => MapSeatState | undefined;
  selected: ReadonlySet<string>;
  viewSeatId: string | null;
}

export interface Audience {
  seatIds: string[];
  /** True when nobody has booked, so every seat is filled as a worst-case preview. */
  fullHouse: boolean;
}

const TAKEN: ReadonlySet<MapSeatState> = new Set<MapSeatState>(['B', 'H']);

export function audienceSeats({ seatIds, stateOf, selected, viewSeatId }: AudienceInput): Audience {
  const isOthers = (id: string) => id !== viewSeatId && !selected.has(id);
  const taken = seatIds.filter((id) => {
    const state = stateOf(id);
    return state !== undefined && TAKEN.has(state) && isOthers(id);
  });
  if (taken.length > 0) return { seatIds: taken, fullHouse: false };
  return {
    seatIds: seatIds.filter((id) => isOthers(id) && stateOf(id) !== 'M'),
    fullHouse: true,
  };
}

/** One line for the viewer, so the picture is never mistaken for live occupancy. */
export function audienceCaption(audience: Audience): string {
  if (audience.fullHouse) return 'Audience: nobody has booked yet, so every seat is filled';
  const n = audience.seatIds.length;
  return `Audience: ${n} ${n === 1 ? 'seat' : 'seats'} taken by other people`;
}
