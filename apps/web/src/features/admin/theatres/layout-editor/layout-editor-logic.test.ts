import { layoutSpecSchema, type LayoutSpec } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../../api/client';
import { previewLayout, previewSeatModel } from './preview-layout';
import {
  addBlock,
  addSection,
  addWheelchairSpaces,
  appendRow,
  editableSpec,
  generateRows,
  newObstruction,
  nextFreeLabel,
  parseBlockList,
  parseSeatNumbers,
  removeBlock,
  removeWheelchairSpaces,
  rowLabelAt,
  rowLabelIndex,
  rowLabels,
  setRowSeatType,
  setScreenType,
  starterSpec,
  updateRow,
  updateSection,
} from './spec-builder';
import { checkLayout, describePath, rowErrorsFor, serverLayoutErrors } from './validation';

const CATEGORIES = [
  { id: 'cat-classic', code: 'CLASSIC', name: 'Classic', colorHex: '#B9B0C4', sortOrder: 0 },
  { id: 'cat-prime', code: 'PRIME', name: 'Prime', colorHex: '#B4485F', sortOrder: 1 },
];
const CODES = CATEGORIES.map((c) => c.code);

describe('row labels', () => {
  it('skips I and O and continues with two letters', () => {
    expect(rowLabels('G', 4)).toEqual(['G', 'H', 'J', 'K']);
    expect(rowLabels('M', 3)).toEqual(['M', 'N', 'P']);
    expect(rowLabelAt(23)).toBe('Z');
    expect(rowLabelAt(24)).toBe('AA');
    expect(rowLabelAt(25)).toBe('AB');
  });

  it('round-trips indexes', () => {
    for (const index of [0, 7, 23, 24, 47, 48, 600]) {
      expect(rowLabelIndex(rowLabelAt(index))).toBe(index);
    }
    expect(rowLabelIndex('I')).toBe(-1);
  });

  it('finds the next free label across sections', () => {
    expect(nextFreeLabel(starterSpec('CLASSIC'))).toBe('J');
    expect(nextFreeLabel({ sections: [] })).toBe('A');
  });
});

describe('row generator', () => {
  it('generates identical rows of blocks with aisles between them', () => {
    const rows = generateRows({
      rowCount: 3,
      firstLabel: 'C',
      blocks: [4, 8, 4],
      category: 'PRIME',
      seatType: 'RECLINER',
    });
    expect(rows.map((r) => r.label)).toEqual(['C', 'D', 'E']);
    expect(rows[0]!.blocks).toEqual([
      { seats: 4, category: 'PRIME', seatType: 'RECLINER' },
      { seats: 8, category: 'PRIME', seatType: 'RECLINER' },
      { seats: 4, category: 'PRIME', seatType: 'RECLINER' },
    ]);
    // Rows do not share block objects (editing one row must not change another).
    expect(rows[0]!.blocks[0]).not.toBe(rows[1]!.blocks[0]);
  });

  it('produces a spec the contract and the geometry accept', () => {
    const report = checkLayout(starterSpec('CLASSIC'), CODES);
    expect(report.fieldErrors).toEqual({});
    expect(report.issues).toEqual([]);
    expect(report.seatCount).toBe(8 * 18);
  });

  it('parses block and seat lists', () => {
    expect(parseBlockList('4, 8,4')).toEqual([4, 8, 4]);
    expect(parseBlockList('4 10')).toEqual([4, 10]);
    expect(parseBlockList('')).toBeNull();
    expect(parseBlockList('4, x')).toBeNull();
    expect(parseBlockList('0')).toBeNull();
    expect(parseBlockList('1,1,1,1,1,1,1')).toBeNull();
    expect(parseSeatNumbers('')).toEqual([]);
    expect(parseSeatNumbers('1, 14 1')).toEqual([1, 14]);
    expect(parseSeatNumbers('2.5')).toBeNull();
  });
});

describe('row edits', () => {
  const [row] = generateRows({
    rowCount: 1,
    firstLabel: 'A',
    blocks: [4, 10, 4],
    category: 'CLASSIC',
    seatType: 'STANDARD',
  });

  it('adds wheelchair spaces as their own blocks at the row ends', () => {
    const both = addWheelchairSpaces(row!, 2, 'both');
    expect(both.blocks.map((b) => [b.seats, b.seatType])).toEqual([
      [2, 'WHEELCHAIR_SPACE'],
      [4, 'STANDARD'],
      [10, 'STANDARD'],
      [4, 'STANDARD'],
      [2, 'WHEELCHAIR_SPACE'],
    ]);
    expect(addWheelchairSpaces(row!, 1, 'right').blocks.at(-1)).toMatchObject({
      seats: 1,
      seatType: 'WHEELCHAIR_SPACE',
      category: 'CLASSIC',
    });
    expect(removeWheelchairSpaces(both)).toEqual(row);
  });

  it('respects the block limit', () => {
    let full = row!;
    for (let i = 0; i < 5; i++) full = addBlock(full);
    expect(full.blocks).toHaveLength(6);
    expect(addBlock(full)).toBe(full);
    expect(addWheelchairSpaces(full, 2, 'left')).toBe(full);
    expect(removeBlock({ ...row!, blocks: [row!.blocks[0]!] }, 0).blocks).toHaveLength(1);
  });

  it('turns rows into recliners but keeps wheelchair spaces', () => {
    const recliners = setRowSeatType(addWheelchairSpaces(row!, 2, 'left'), 'RECLINER');
    expect(recliners.blocks.map((b) => b.seatType)).toEqual([
      'WHEELCHAIR_SPACE',
      'RECLINER',
      'RECLINER',
      'RECLINER',
    ]);
  });

  it('wheelchair spaces and recliner rows generate the right seats', () => {
    let spec = starterSpec('CLASSIC');
    spec = updateRow(spec, 0, 0, (r) => addWheelchairSpaces(r, 2, 'both'));
    spec = updateRow(spec, 0, 7, (r) => setRowSeatType(r, 'RECLINER'));
    // Recliners are deeper: more row pitch, so a deeper and wider hall.
    spec = updateSection(spec, 0, { rowPitchM: 1.8 });
    spec = { ...spec, hall: { widthM: 22, depthM: 24, heightM: 9 } };
    const report = checkLayout(spec, CODES);
    expect(report.issues).toEqual([]);
    expect(report.wheelchairSpaces).toBe(4);
    const layout = previewLayout(report.spec!, CATEGORIES);
    expect(layout.seats.filter((s) => s.type === 'RECLINER')).toHaveLength(18);
  });

  it('appends rows with the next label', () => {
    const spec = appendRow(starterSpec('CLASSIC'), 0);
    expect(spec.sections[0]!.rows.at(-1)!.label).toBe('J');
  });
});

describe('sections, obstructions and screens', () => {
  it('adds a balcony on the first floor with a balcony edge', () => {
    const spec = addSection(starterSpec('CLASSIC'), 'balcony', 'PRIME');
    const balcony = spec.sections[1]!;
    expect(balcony).toMatchObject({ code: 'BALCONY', floorLevel: 1 });
    expect(balcony.rows[0]!.label).toBe('J');
    expect(spec.elements).toEqual([expect.objectContaining({ type: 'BALCONY_EDGE' })]);
    const report = checkLayout(spec, CODES);
    expect(report.fieldErrors).toEqual({});
    expect(report.issues).toEqual([]);
  });

  it('adds rear stalls behind the last row with unique codes', () => {
    let spec = addSection(starterSpec('CLASSIC'), 'stalls', 'PRIME');
    spec = { ...spec, hall: { ...spec.hall, depthM: 30 } };
    spec = addSection(spec, 'stalls', 'PRIME');
    expect(spec.sections.map((s) => s.code)).toEqual(['MAIN', 'REAR', 'REAR2']);
    expect(spec.sections[1]!.firstRowDistanceM).toBe(4.5 + 7 + 1);
    expect(checkLayout(spec, CODES).issues).toEqual([]);
  });

  it('a pillar on a seat is reported against that row', () => {
    const spec = starterSpec('CLASSIC');
    const pillar = newObstruction(spec, 'PILLAR', { x: 0, z: 4.5 });
    const report = checkLayout({ ...spec, elements: [pillar] }, CODES);
    expect(report.issues.map((i) => i.code)).toEqual(['OVERLAP']);
    expect(report.rowErrors).toEqual({ 'sections.0.rows.0': expect.stringContaining('pillar') });
  });

  it('sets curvature by screen type', () => {
    const flat = starterSpec('CLASSIC').screen;
    expect(setScreenType(flat, 'IMAX')).toMatchObject({ type: 'IMAX', curvatureRadiusM: 30 });
    expect(setScreenType(setScreenType(flat, 'CURVED'), 'FLAT').curvatureRadiusM).toBeNull();
  });
});

describe('validation mapping', () => {
  it('maps contract errors to field paths with plain messages', () => {
    const spec = updateRow(starterSpec('CLASSIC'), 0, 2, (r) => ({
      ...r,
      label: 'b',
      blocks: [{ ...r.blocks[0]!, seats: 0 }],
    }));
    const bad = { ...spec, hall: { ...spec.hall, widthM: Number.NaN } };
    const report = checkLayout(bad, CODES);
    expect(report.spec).toBeNull();
    expect(report.fieldErrors).toMatchObject({
      'hall.widthM': 'Enter a number',
      'sections.0.rows.2.label': 'Row labels are 1–3 capital letters',
      'sections.0.rows.2.blocks.0.seats': 'Must be at least 1',
    });
  });

  it('reports geometry problems and unknown categories', () => {
    const spec = starterSpec('MYSTERY');
    const narrow: LayoutSpec = {
      ...spec,
      hall: { ...spec.hall, widthM: 12 },
      screen: { ...spec.screen, widthM: 10 },
    };
    const report = checkLayout(narrow, CODES);
    expect(report.issues.map((i) => i.code)).toEqual(['OUT_OF_BOUNDS', 'UNKNOWN_CATEGORY']);
    expect(Object.keys(report.rowErrors)).toContain('sections.0.rows.0');
  });

  it('pins issues to rows by seat label, including double letters', () => {
    const spec = layoutSpecSchema.parse({
      ...starterSpec('CLASSIC'),
      sections: [
        {
          ...starterSpec('CLASSIC').sections[0]!,
          rows: generateRows({
            rowCount: 2,
            firstLabel: 'Z',
            blocks: [4],
            category: 'CLASSIC',
            seatType: 'STANDARD',
          }),
        },
      ],
    });
    expect(
      rowErrorsFor(spec, [{ code: 'OVERLAP', message: 'Overlap', seats: ['AA3', 'Z1'] }]),
    ).toEqual({ 'sections.0.rows.1': 'Overlap', 'sections.0.rows.0': 'Overlap' });
  });

  it('maps server errors onto editor fields and issues', () => {
    const validation = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'The request is not valid',
      fields: [{ path: 'spec.sections.0.rowPitchM', message: 'Too small' }],
    });
    expect(serverLayoutErrors(validation).fieldErrors).toEqual({
      'sections.0.rowPitchM': 'Too small',
    });
    const invalid = new ApiError({
      code: 'LAYOUT_INVALID',
      message: '3 seats fall outside the hall walls',
      meta: { issues: [{ code: 'OUT_OF_BOUNDS', message: '3 seats fall outside', seats: ['A1'] }] },
    });
    expect(serverLayoutErrors(invalid)).toMatchObject({
      issues: [{ code: 'OUT_OF_BOUNDS', seats: ['A1'] }],
      message: '3 seats fall outside the hall walls',
    });
    expect(serverLayoutErrors(new Error('boom')).message).toBe('Something went wrong. Try again.');
  });

  it('describes paths for people', () => {
    const spec = starterSpec('CLASSIC');
    expect(describePath('sections.0.rows.2.blocks.1.seats', spec)).toBe(
      'Section Main › Row C › Block 2 › Seats',
    );
    expect(describePath('screen.widthM')).toBe('Screen › Width');
    expect(describePath('elements.0.box.x')).toBe('Obstruction 1 › Position › x');
  });
});

describe('preview layout', () => {
  it('builds a customer-identical layout with stable ids', () => {
    let spec = starterSpec('CLASSIC');
    spec = updateRow(spec, 0, 0, (r) => ({ ...r, unsellableSeats: [1] }));
    const layout = previewLayout(spec, CATEGORIES);
    expect(layout.seats).toHaveLength(144);
    expect(layout.seats[0]).toMatchObject({ id: 'seat-A1', rowId: 'row-A', sellable: false });
    expect(layout.categories).toEqual([
      { id: 'cat-classic', code: 'CLASSIC', name: 'Classic', colorHex: '#B9B0C4' },
    ]);
    const model = previewSeatModel(layout, 'INR');
    expect(model.byId.get('seat-A1')!.state).toBe('X');
    expect(model.byId.get('seat-A2')!.state).toBe('A');
  });

  it('shows unknown categories in grey', () => {
    const layout = previewLayout(starterSpec('MYSTERY'), CATEGORIES);
    expect(layout.categories[0]).toMatchObject({ name: 'MYSTERY (unknown)' });
  });

  it('loads stored specs and rejects broken ones', () => {
    expect(editableSpec(starterSpec('CLASSIC'))).not.toBeNull();
    expect(editableSpec({ hall: {} })).toBeNull();
  });
});
