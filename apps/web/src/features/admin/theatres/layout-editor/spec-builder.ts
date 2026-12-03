import {
  layoutSpecSchema,
  type ElementSpec,
  type LayoutSpec,
  type RowSpec,
  type ScreenSpec,
  type SeatBlockSpec,
  type SectionSpec,
} from '@theatre-buddy/contracts';

/**
 * The layout editor's model is the layout spec itself (`LayoutSpec`, every default filled
 * in), so what the admin edits is exactly what the server receives. These pure helpers are
 * the editor's operations: the row generator, row and block edits, sections, obstructions
 * and screen presets. Everything returns a new spec; nothing is mutated.
 */

/** Row letters as Indian booking sites use them: no I or O (they read as 1 and 0). */
export const ROW_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const MAX_BLOCKS_PER_ROW = 6;
export const MAX_ROWS_PER_SECTION = 40;

/** Spreadsheet-style sequence over ROW_LETTERS: A … Z, then AA, AB … (max 3 letters). */
export function rowLabelAt(index: number): string {
  let n = index;
  let label = '';
  do {
    label = ROW_LETTERS[n % ROW_LETTERS.length]! + label;
    n = Math.floor(n / ROW_LETTERS.length) - 1;
  } while (n >= 0);
  return label;
}

/** Index of a label in the sequence, or -1 for labels outside it (e.g. containing I). */
export function rowLabelIndex(label: string): number {
  let index = 0;
  for (const char of label) {
    const digit = ROW_LETTERS.indexOf(char);
    if (digit < 0) return -1;
    index = index * ROW_LETTERS.length + digit + 1;
  }
  return index - 1;
}

/** `count` labels starting at `first`. */
export function rowLabels(first: string, count: number): string[] {
  const start = Math.max(0, rowLabelIndex(first));
  return Array.from({ length: count }, (_, i) => rowLabelAt(start + i));
}

/** The first label after every label already used in the hall. */
export function nextFreeLabel(spec: Pick<LayoutSpec, 'sections'>): string {
  const used = spec.sections.flatMap((s) => s.rows.map((r) => rowLabelIndex(r.label)));
  return rowLabelAt(used.length ? Math.max(...used) + 1 : 0);
}

// ---------------------------------------------------------------------------
// Row generator
// ---------------------------------------------------------------------------

export interface RowGeneratorInput {
  rowCount: number;
  firstLabel: string;
  /** Seats per block, left to right; an aisle separates consecutive blocks. */
  blocks: number[];
  category: string;
  seatType: 'STANDARD' | 'RECLINER';
}

/** Identical rows: `rowCount` rows of the given blocks, labelled from `firstLabel`. */
export function generateRows(input: RowGeneratorInput): RowSpec[] {
  const blocks: SeatBlockSpec[] = input.blocks.map((seats) => ({
    seats,
    category: input.category,
    seatType: input.seatType,
  }));
  return rowLabels(input.firstLabel, input.rowCount).map((label) => ({
    label,
    blocks: blocks.map((b) => ({ ...b })),
    offsetXM: 0,
    unsellableSeats: [],
  }));
}

/** Parses "4, 8, 4" into block sizes; null when any part is not a positive whole number. */
export function parseBlockList(text: string): number[] | null {
  const parts = text
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > MAX_BLOCKS_PER_ROW) return null;
  const numbers = parts.map(Number);
  return numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 40) ? numbers : null;
}

/** Parses "1, 2, 14" into seat numbers (empty text = none); null when invalid. */
export function parseSeatNumbers(text: string): number[] | null {
  const parts = text
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const numbers = parts.map(Number);
  return numbers.every((n) => Number.isInteger(n) && n >= 1) ? [...new Set(numbers)] : null;
}

// ---------------------------------------------------------------------------
// Row edits
// ---------------------------------------------------------------------------

export const rowSeatCount = (row: RowSpec) => row.blocks.reduce((sum, b) => sum + b.seats, 0);

/**
 * Adds wheelchair spaces as their own block at one or both ends of the row (an aisle
 * separates them from the seats, which is how venues give step-free access). The new
 * block takes the category of the block it sits next to. Rows already at the block limit
 * are returned unchanged.
 */
export function addWheelchairSpaces(
  row: RowSpec,
  count: number,
  side: 'left' | 'right' | 'both',
): RowSpec {
  const needed = side === 'both' ? 2 : 1;
  if (row.blocks.length + needed > MAX_BLOCKS_PER_ROW || count < 1) return row;
  const space = (next: SeatBlockSpec): SeatBlockSpec => ({
    seats: count,
    category: next.category,
    seatType: 'WHEELCHAIR_SPACE',
  });
  const blocks = [...row.blocks];
  if (side !== 'right') blocks.unshift(space(row.blocks[0]!));
  if (side !== 'left') blocks.push(space(row.blocks.at(-1)!));
  return { ...row, blocks };
}

/** Removes every wheelchair block from a row (keeps at least one block). */
export function removeWheelchairSpaces(row: RowSpec): RowSpec {
  const blocks = row.blocks.filter((b) => b.seatType !== 'WHEELCHAIR_SPACE');
  return blocks.length ? { ...row, blocks } : row;
}

/** Turns a row's seats into recliners (or back to standard); wheelchair spaces stay. */
export function setRowSeatType(row: RowSpec, seatType: 'STANDARD' | 'RECLINER'): RowSpec {
  return {
    ...row,
    blocks: row.blocks.map((b) =>
      b.seatType === 'WHEELCHAIR_SPACE' || b.seatType === 'COMPANION' ? b : { ...b, seatType },
    ),
  };
}

export function setRowCategory(row: RowSpec, category: string): RowSpec {
  return { ...row, blocks: row.blocks.map((b) => ({ ...b, category })) };
}

export function updateBlock(row: RowSpec, index: number, patch: Partial<SeatBlockSpec>): RowSpec {
  return { ...row, blocks: row.blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)) };
}

export function addBlock(row: RowSpec): RowSpec {
  if (row.blocks.length >= MAX_BLOCKS_PER_ROW) return row;
  const last = row.blocks.at(-1)!;
  return { ...row, blocks: [...row.blocks, { ...last, seatType: 'STANDARD', seats: 4 }] };
}

export function removeBlock(row: RowSpec, index: number): RowSpec {
  if (row.blocks.length <= 1) return row;
  return { ...row, blocks: row.blocks.filter((_, i) => i !== index) };
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export function updateSection(
  spec: LayoutSpec,
  index: number,
  patch: Partial<SectionSpec>,
): LayoutSpec {
  return {
    ...spec,
    sections: spec.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)),
  };
}

export function updateRow(
  spec: LayoutSpec,
  sectionIndex: number,
  rowIndex: number,
  change: (row: RowSpec) => RowSpec,
): LayoutSpec {
  const section = spec.sections[sectionIndex]!;
  return updateSection(spec, sectionIndex, {
    rows: section.rows.map((r, i) => (i === rowIndex ? change(r) : r)),
  });
}

export function removeRow(spec: LayoutSpec, sectionIndex: number, rowIndex: number): LayoutSpec {
  const section = spec.sections[sectionIndex]!;
  if (section.rows.length <= 1) return spec;
  return updateSection(spec, sectionIndex, {
    rows: section.rows.filter((_, i) => i !== rowIndex),
  });
}

/** Appends a copy of the section's last row with the next free label. */
export function appendRow(spec: LayoutSpec, sectionIndex: number): LayoutSpec {
  const section = spec.sections[sectionIndex]!;
  if (section.rows.length >= MAX_ROWS_PER_SECTION) return spec;
  const last = section.rows.at(-1)!;
  return updateSection(spec, sectionIndex, {
    rows: [...section.rows, { ...last, label: nextFreeLabel(spec), unsellableSeats: [] }],
  });
}

/** Where a section's last row sits: used to place a new section behind it. */
function sectionEnd(section: SectionSpec) {
  const rows = section.rows.length - 1;
  return {
    z: section.firstRowDistanceM + rows * section.rowPitchM,
    y: section.startElevationM + rows * section.riserM,
  };
}

const round = (value: number) => Math.round(value * 100) / 100;

function uniqueCode(spec: LayoutSpec, base: string): string {
  const codes = new Set(spec.sections.map((s) => s.code));
  if (!codes.has(base)) return base;
  for (let i = 2; ; i++) if (!codes.has(`${base}${i}`)) return `${base}${i}`;
}

/**
 * Adds a section behind the existing ones. `stalls` continues the main floor's rake;
 * `balcony` is an upper floor (floorLevel 1) that starts above and behind the stalls, with
 * a balcony edge in front of its first row so the 3D view shows the front rail.
 */
export function addSection(
  spec: LayoutSpec,
  kind: 'stalls' | 'balcony',
  category: string,
): LayoutSpec {
  const last = spec.sections.at(-1);
  const end = last ? sectionEnd(last) : { z: 4, y: 0 };
  const balcony = kind === 'balcony';
  const firstRowDistanceM = round(
    balcony ? Math.max(4, spec.hall.depthM * 0.55) : end.z + (last?.rowPitchM ?? 1),
  );
  const startElevationM = round(balcony ? Math.min(spec.hall.heightM - 3, 4.5) : end.y);
  const section: SectionSpec = {
    code: uniqueCode(spec, balcony ? 'BALCONY' : 'REAR'),
    name: balcony ? 'Balcony' : 'Rear stalls',
    floorLevel: balcony ? 1 : 0,
    firstRowDistanceM,
    rowPitchM: 1,
    seatWidthM: 0.55,
    aisleWidthM: 1.2,
    startElevationM: Math.max(0, startElevationM),
    riserM: balcony ? 0.35 : (last?.riserM ?? 0.2),
    curveRadiusM: null,
    rows: generateRows({
      rowCount: 3,
      firstLabel: nextFreeLabel(spec),
      blocks: [4, 10, 4],
      category,
      seatType: 'STANDARD',
    }),
  };
  const elements: ElementSpec[] = balcony
    ? [
        ...spec.elements,
        {
          type: 'BALCONY_EDGE',
          box: {
            x: 0,
            y: section.startElevationM,
            z: round(firstRowDistanceM - 0.9),
            w: round(Math.max(2, spec.hall.widthM - 1)),
            h: 1,
            d: 0.3,
          },
          blocksView: false,
        },
      ]
    : spec.elements;
  return { ...spec, sections: [...spec.sections, section], elements };
}

export function removeSection(spec: LayoutSpec, index: number): LayoutSpec {
  if (spec.sections.length <= 1) return spec;
  return { ...spec, sections: spec.sections.filter((_, i) => i !== index) };
}

// ---------------------------------------------------------------------------
// Obstructions and screen
// ---------------------------------------------------------------------------

export type ObstructionType = 'PILLAR' | 'WALL' | 'RAILING' | 'STAIRS' | 'EXIT' | 'BALCONY_EDGE';

/** A pillar from floor to ceiling, 0.5 m square, at (x, z); blocks the view by default. */
export function newObstruction(
  spec: LayoutSpec,
  type: ObstructionType,
  at: { x: number; z: number },
): ElementSpec {
  const pillar = type === 'PILLAR';
  return {
    type,
    box: {
      x: at.x,
      y: 0,
      z: at.z,
      w: pillar ? 0.5 : 2,
      h: pillar ? spec.hall.heightM : 1,
      d: pillar ? 0.5 : 0.3,
    },
    blocksView: pillar || type === 'WALL',
  };
}

export function updateElement(spec: LayoutSpec, index: number, element: ElementSpec): LayoutSpec {
  return { ...spec, elements: spec.elements.map((e, i) => (i === index ? element : e)) };
}

export function removeElement(spec: LayoutSpec, index: number): LayoutSpec {
  return { ...spec, elements: spec.elements.filter((_, i) => i !== index) };
}

/** Typical curvature per screen type; flat screens have none. */
const DEFAULT_CURVATURE_M = { FLAT: null, CURVED: 25, IMAX: 30 } as const;

export function setScreenType(screen: ScreenSpec, type: ScreenSpec['type']): ScreenSpec {
  return {
    ...screen,
    type,
    curvatureRadiusM:
      type === 'FLAT' ? null : (screen.curvatureRadiusM ?? DEFAULT_CURVATURE_M[type]),
  };
}

// ---------------------------------------------------------------------------
// Starting points
// ---------------------------------------------------------------------------

/** A sensible first layout for an empty hall: 8 rows of 4 + 10 + 4 seats with a rake. */
export function starterSpec(category: string): LayoutSpec {
  return layoutSpecSchema.parse({
    hall: { widthM: 18, depthM: 16, heightM: 8 },
    screen: { type: 'FLAT', widthM: 12, heightM: 5, bottomElevationM: 1 },
    sections: [
      {
        code: 'MAIN',
        name: 'Main',
        firstRowDistanceM: 4.5,
        rowPitchM: 1,
        seatWidthM: 0.55,
        aisleWidthM: 1.2,
        riserM: 0.25,
        rows: generateRows({
          rowCount: 8,
          firstLabel: 'A',
          blocks: [4, 10, 4],
          category,
          seatType: 'STANDARD',
        }),
      },
    ],
  });
}

/**
 * A stored spec as an editable spec. The server stores the parsed spec, so parsing again
 * only fills defaults that older versions may lack; an unreadable spec yields null.
 */
export function editableSpec(stored: unknown): LayoutSpec | null {
  const parsed = layoutSpecSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}
