import {
  groupRecommendationResponseSchema,
  layoutSchema,
  seatMapSchema,
  type GroupRecommendationRequestInput,
} from '@theatre-buddy/contracts';
import { apiRequest } from './client';

export const seatingKeys = {
  layout: (layoutId: string) => ['layout', layoutId] as const,
  seatMap: (showId: string) => ['seat-map', showId] as const,
};

type Signal = { signal?: AbortSignal };

/** Published layouts never change: cache them for the whole session. */
export const fetchLayout = (layoutId: string, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/layouts/${encodeURIComponent(layoutId)}`,
    layoutSchema,
    signal ? { signal } : {},
  );

/** Live seat states; small and refreshed often. */
export const fetchSeatMap = (showId: string, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/shows/${encodeURIComponent(showId)}/seat-map`,
    seatMapSchema,
    signal ? { signal } : {},
  );

/** Ranked seat suggestions for a group (docs/06). Advice only: nothing is held. */
export const fetchGroupRecommendations = (showId: string, body: GroupRecommendationRequestInput) =>
  apiRequest(
    `/api/v1/shows/${encodeURIComponent(showId)}/group-recommendations`,
    groupRecommendationResponseSchema,
    { method: 'POST', body },
  );
