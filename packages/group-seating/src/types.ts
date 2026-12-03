import type { GroupPreference, RecommendationKind, SeatType } from '@theatre-buddy/contracts';

/** One seat of one show, as the algorithm sees it (docs/06 §2). */
export interface SeatNode {
  id: string;
  label: string;
  /** Identifies the row; seats in different rows are never adjacent. */
  rowKey: string;
  rowLabel: string;
  /** Front-to-back order of the row in the hall. */
  rowOrder: number;
  /** Rows in different sections are not treated as "one behind the other". */
  sectionKey: string;
  /** Block between aisles; seats in different segments are not adjacent. */
  segment: number;
  /** Position in the row, left to right. Adjacent seats have consecutive indexes. */
  index: number;
  /** Plan position in metres. */
  x: number;
  z: number;
  categoryId: string;
  /** null when the category has no price for this show (never offered). */
  priceMinor: number | null;
  /** 0–100 from the layout's view metrics. */
  viewScore: number;
  type: SeatType;
  /** Free to sell now (available, or an expired hold). */
  available: boolean;
}

export interface GroupRequest {
  groupSize: number;
  categoryIds?: string[] | undefined;
  maxPricePerSeatMinor?: number | undefined;
  allowSplit: boolean;
  wheelchairSpaces: number;
  preference: GroupPreference;
  limit: number;
}

export interface Candidate {
  kind: RecommendationKind;
  /** Selected seats, ordered by row then position. */
  seats: SeatNode[];
  /** 0–1 */
  score: number;
  shape?: 'STACKED' | 'ACROSS_AISLE';
  features: { meanView: number; centre: number; priceQ: number };
}

/** A maximal-length list of eligible, physically adjacent seats (one row, one segment). */
export interface Run {
  seats: SeatNode[];
}
