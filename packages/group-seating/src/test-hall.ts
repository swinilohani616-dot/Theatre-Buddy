import type { GroupRequest, SeatNode } from './types.js';

/**
 * Builds a hall from text, one string per row (front row first):
 *   .  free regular seat      x  taken seat
 *   p  free premium seat      w  free wheelchair space
 *   |  aisle (starts a new segment)
 * Seats are 0.55 m apart, aisles 1.2 m, rows 1 m apart, and every row is centred on x = 0.
 * Regular seats cost 200.00, premium 350.00.
 */
export function hall(
  rows: string[],
  options: { view?: (row: number, x: number) => number; section?: (row: number) => string } = {},
): SeatNode[] {
  const seats: SeatNode[] = [];
  rows.forEach((pattern, rowIndex) => {
    const rowLabel = String.fromCharCode(65 + rowIndex);
    const width = [...pattern].reduce((w, ch) => w + (ch === '|' ? 1.2 : 0.55), 0);
    let x = -width / 2;
    let segment = 0;
    let index = 0;
    for (const ch of pattern) {
      if (ch === '|') {
        segment += 1;
        x += 1.2;
        continue;
      }
      const centre = x + 0.275;
      x += 0.55;
      index += 1;
      seats.push({
        id: `${rowLabel}${index}`,
        label: `${rowLabel}${index}`,
        rowKey: rowLabel,
        rowLabel,
        rowOrder: rowIndex,
        sectionKey: options.section?.(rowIndex) ?? 'MAIN',
        segment,
        index: index - 1,
        x: centre,
        z: 4 + rowIndex,
        categoryId: ch === 'p' ? 'premium' : 'regular',
        priceMinor: ch === 'p' ? 35000 : 20000,
        viewScore: options.view?.(rowIndex, centre) ?? 70,
        type: ch === 'w' ? 'WHEELCHAIR_SPACE' : 'STANDARD',
        available: ch !== 'x',
      });
    }
  });
  return seats;
}

export function request(overrides: Partial<GroupRequest> = {}): GroupRequest {
  return {
    groupSize: 2,
    allowSplit: true,
    wheelchairSpaces: 0,
    preference: 'BALANCED',
    limit: 5,
    ...overrides,
  };
}
