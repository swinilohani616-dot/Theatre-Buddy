import type { Layout, LayoutSeat, SeatType } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';

/**
 * Seat instances for the 3D scene (docs/05 §5, §9). One InstancedMesh per seat model;
 * each instance is placed exactly at the seat's stored position and rotation. Pure, so
 * the transforms are unit tested against the layout payload.
 */

export type SeatModelKind = 'standard' | 'recliner' | 'wheelchair';
export const SEAT_MODEL_KINDS: SeatModelKind[] = ['standard', 'recliner', 'wheelchair'];

export function seatModelKind(type: SeatType): SeatModelKind {
  if (type === 'RECLINER') return 'recliner';
  if (type === 'WHEELCHAIR_SPACE') return 'wheelchair';
  return 'standard';
}

/** The seat model fills this share of the seat's width, leaving a gap between neighbours. */
export const SEAT_WIDTH_FILL = 0.9;

export interface SeatTransform {
  /** Seat centre on its floor, exactly `seat.position`. */
  position: Vec3;
  /** Radians about +y, exactly `seat.rotationYDeg`. */
  rotationY: number;
  /** The seat models are built on a 1 × 1 m footprint and scaled to the seat's size. */
  scale: Vec3;
}

export function seatTransform(
  seat: Pick<LayoutSeat, 'position' | 'rotationYDeg' | 'widthM' | 'depthM'>,
): SeatTransform {
  return {
    position: { ...seat.position },
    rotationY: (seat.rotationYDeg * Math.PI) / 180,
    scale: { x: seat.widthM * SEAT_WIDTH_FILL, y: 1, z: seat.depthM },
  };
}

/** Why a seat can't be drawn, or null when it can. */
export function seatProblem(seat: LayoutSeat, hall: Layout['hall']): string | null {
  const values = [
    seat.position.x,
    seat.position.y,
    seat.position.z,
    seat.rotationYDeg,
    seat.widthM,
    seat.depthM,
    seat.eyeHeightM,
  ];
  if (!values.every(Number.isFinite)) return 'non-finite coordinates';
  if (seat.widthM <= 0 || seat.depthM <= 0) return 'zero size';
  const tolerance = 0.05;
  if (
    Math.abs(seat.position.x) > hall.widthM / 2 + tolerance ||
    seat.position.z < 0 ||
    seat.position.z > hall.depthM + tolerance ||
    seat.position.y < 0 ||
    seat.position.y >= hall.heightM
  )
    return 'outside the hall';
  return null;
}

export interface SeatInstanceGroup {
  kind: SeatModelKind;
  /** Seat ids in instance order: instance i draws seat `seatIds[i]`. */
  seatIds: string[];
  transforms: SeatTransform[];
}

export interface SeatInstances {
  groups: SeatInstanceGroup[];
  /** seat id → which mesh and instance draws it (for picking and highlighting). */
  index: Map<string, { kind: SeatModelKind; instance: number }>;
  /** Seats left out of the scene because their geometry is unusable. */
  rejected: { seatId: string; label: string; reason: string }[];
}

export function buildSeatInstances(layout: Pick<Layout, 'hall' | 'seats'>): SeatInstances {
  const groups = new Map<SeatModelKind, SeatInstanceGroup>(
    SEAT_MODEL_KINDS.map((kind) => [kind, { kind, seatIds: [], transforms: [] }]),
  );
  const index = new Map<string, { kind: SeatModelKind; instance: number }>();
  const rejected: SeatInstances['rejected'] = [];
  for (const seat of layout.seats) {
    const problem = seatProblem(seat, layout.hall);
    if (problem) {
      rejected.push({ seatId: seat.id, label: seat.label, reason: problem });
      continue;
    }
    const group = groups.get(seatModelKind(seat.type))!;
    index.set(seat.id, { kind: group.kind, instance: group.seatIds.length });
    group.seatIds.push(seat.id);
    group.transforms.push(seatTransform(seat));
  }
  return { groups: [...groups.values()].filter((g) => g.seatIds.length > 0), index, rejected };
}
