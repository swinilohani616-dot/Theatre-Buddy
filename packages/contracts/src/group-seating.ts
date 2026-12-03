import { z } from 'zod';
import { MAX_SEATS_PER_BOOKING } from './layout.js';
import { moneySchema } from './money.js';

/** docs/06: what the group asks for. */
export const GROUP_PREFERENCES = ['BEST_VIEW', 'BALANCED', 'LOWEST_PRICE'] as const;
export type GroupPreference = (typeof GROUP_PREFERENCES)[number];

export const groupRecommendationRequestSchema = z
  .object({
    groupSize: z.number().int().min(1).max(MAX_SEATS_PER_BOOKING),
    /** Only seats in these categories. */
    categoryIds: z.array(z.uuid()).max(10).optional(),
    maxPricePerSeatMinor: z.number().int().min(0).optional(),
    /** Allow near-together arrangements when no single block fits. */
    allowSplit: z.boolean().default(true),
    /** How many of the group need a wheelchair space. */
    wheelchairSpaces: z.number().int().min(0).max(MAX_SEATS_PER_BOOKING).default(0),
    preference: z.enum(GROUP_PREFERENCES).default('BALANCED'),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .refine((r) => r.wheelchairSpaces <= r.groupSize, {
    path: ['wheelchairSpaces'],
    message: 'Cannot exceed the group size',
  });
export type GroupRecommendationRequest = z.infer<typeof groupRecommendationRequestSchema>;
export type GroupRecommendationRequestInput = z.input<typeof groupRecommendationRequestSchema>;

/**
 * CONTIGUOUS: side by side in one row. SPLIT: two blocks, one behind the other or across
 * an aisle. CLUSTER: seats close together but not side by side (nearly full shows).
 */
export const RECOMMENDATION_KINDS = ['CONTIGUOUS', 'SPLIT', 'CLUSTER'] as const;
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number];

export const recommendationSchema = z.object({
  rank: z.number().int().min(1),
  /** 0–1; only meaningful for comparing recommendations within one response. */
  score: z.number().min(0).max(1),
  kind: z.enum(RECOMMENDATION_KINDS),
  seatIds: z.array(z.string()),
  labels: z.array(z.string()),
  /** Runs of adjacent seats, e.g. [{ rowLabel: "G", fromLabel: "G9", toLabel: "G13" }]. */
  blocks: z.array(z.object({ rowLabel: z.string(), fromLabel: z.string(), toLabel: z.string() })),
  total: moneySchema,
  reasons: z.array(z.string()),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

export const groupRecommendationResponseSchema = z.object({
  /** Seat-map version the recommendations were computed from (docs/02 §5). */
  availabilityVersion: z.number().int(),
  recommendations: z.array(recommendationSchema),
  /** True when no side-by-side block was available and splits or clusters were used. */
  fallbackUsed: z.boolean(),
});
export type GroupRecommendationResponse = z.infer<typeof groupRecommendationResponseSchema>;
