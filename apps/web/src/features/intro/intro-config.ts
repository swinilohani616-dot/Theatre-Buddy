/**
 * Everything that tunes the "Cinema Seat Preview" intro, in one place. Times are
 * milliseconds from the start of the sequence; durations are milliseconds.
 */
export const INTRO_TIMING = {
  // 1. The seat map card.
  cardIn: 0,
  screenArcDraw: 700,
  rowsStart: 350,
  rowStagger: 85,

  // 2. The cursor picks two seats.
  cursorEnter: 1200,
  cursorToSeats: 450,
  hover: 1650,
  click: 2050,
  /** The seat fill springs; the footer updates just after. */
  footerUpdate: 2150,

  // 3. Preview.
  cursorToPreview: 2250,
  previewPress: 2560,
  crossfade: 2650,
  crossfadeDuration: 400,
  /** Longest wait for the 3D chunk after Preview before falling back to the 2D ending. */
  sceneTimeout: 2200,

  // 4. The camera flies into the seat.
  flight: 3000,
  flightDuration: 2200,

  // 5. The headline on the screen.
  reveal: 5200,
  cardOut: 300,
  headlineStagger: 70,
  subline: 6000,
  done: 6500,

  // 6. Entering the site.
  pushDuration: 700,
  fadeToBlack: 550,
} as const;

/** Tonight's show on the card. */
export const INTRO_SHOW = { label: "Tonight's show", meta: 'Hall 3 · 20:30', tickets: 2 } as const;

/** Price per seat in rupees (display only). */
export const INTRO_SEAT_PRICE = 250;

/** The seats the cursor picks: row F, seats 7–8 (just right of the centre aisle). */
export const INTRO_PICK = { row: 'F', seats: [7, 8] } as const;

/** Share of seats shown as taken (seeded, so every visit draws the same map). */
export const TAKEN_SHARE = 0.5;
export const TAKEN_SEED = 20_30;

/** Rows front (nearest the screen) to back, and seats per block (two blocks, centre aisle). */
export const INTRO_ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;
export const SEATS_PER_BLOCK = 6;

/** 3D: the renderer's pixel ratio cap, and the camera's idle "breathing". */
export const INTRO_3D = {
  maxDpr: 1.5,
  breathe: { amplitudeM: 0.012, speed: 0.55 },
} as const;
