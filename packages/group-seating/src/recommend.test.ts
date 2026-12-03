import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_CLUSTER_SPREAD_M } from './cluster.js';
import { TopN } from './contiguous.js';
import { recommend } from './recommend.js';
import { splitSizes } from './splits.js';
import { hall, request } from './test-hall.js';

const labels = (seats: ReturnType<typeof hall>, req = request()) =>
  recommend(seats, req).recommendations.map((r) => r.labels.join(' '));

describe('side-by-side blocks', () => {
  it('only ever offers free, adjacent seats', () => {
    const seats = hall(['..x...x..']);
    const result = recommend(seats, request({ groupSize: 3 }));
    // A1 A2 free, A3 taken, A4–A6 free, A7 taken, A8 A9 free.
    expect(result.recommendations.map((r) => r.labels)).toEqual([['A4', 'A5', 'A6']]);
    expect(result.recommendations[0]).toMatchObject({
      kind: 'CONTIGUOUS',
      blocks: [{ rowLabel: 'A', fromLabel: 'A4', toLabel: 'A6' }],
    });
  });

  it('never treats seats across an aisle as adjacent', () => {
    const result = recommend(hall(['..|..']), request({ groupSize: 4, allowSplit: false }));
    expect(result.recommendations).toEqual([]);
  });

  it('prefers the centre and the better view', () => {
    const seats = hall(['..........', '..........'], {
      view: (row, x) => 90 - Math.abs(x) * 8 - row * 5,
    });
    const best = recommend(seats, request({ groupSize: 2, preference: 'BEST_VIEW' }))
      .recommendations[0]!;
    expect(best.labels).toEqual(['A5', 'A6']);
    expect(best.reasons).toContain('Near the centre');
  });

  it('trades view for price when asked', () => {
    // Premium seats have the better view; regular ones are cheaper.
    const seats = hall(['ppppp|.....'], { view: (_row, x) => (x < 0 ? 90 : 50) });
    const cheap = recommend(seats, request({ groupSize: 2, preference: 'LOWEST_PRICE' }))
      .recommendations[0]!;
    const view = recommend(seats, request({ groupSize: 2, preference: 'BEST_VIEW' }))
      .recommendations[0]!;
    expect(cheap.labels.every((l) => Number(l.slice(1)) > 5)).toBe(true);
    expect(cheap.totalMinor).toBe(40000);
    expect(cheap.reasons).toContain('Among the cheapest options');
    expect(view.labels.every((l) => Number(l.slice(1)) <= 5)).toBe(true);
  });

  it('avoids stranding a single seat next to the group', () => {
    // Six free seats, four people: starting at A2 would leave A1 and A6 alone.
    const seats = hall(['x......x']);
    const result = recommend(seats, request({ groupSize: 4, allowSplit: false }));
    // A3–A6 is the most central window, but it leaves A2 and A7 stranded, so it must rank last.
    expect(result.recommendations.map((r) => r.labels[0])).toEqual(['A2', 'A4', 'A3']);
  });

  it('handles groups of one', () => {
    expect(labels(hall(['x.x']), request({ groupSize: 1 }))).toEqual(['A2']);
  });
});

describe('hard constraints', () => {
  it('filters by category and maximum price', () => {
    const seats = hall(['pppp|....']);
    expect(
      labels(seats, request({ groupSize: 2, categoryIds: ['premium'], allowSplit: false })).every(
        (l) => /A[1-4] /.test(`${l} `),
      ),
    ).toBe(true);
    expect(
      labels(seats, request({ groupSize: 2, maxPricePerSeatMinor: 20000 })).every(
        (l) => !/A[1-4] /.test(`${l} `),
      ),
    ).toBe(true);
  });

  it('keeps wheelchair spaces for groups that need them, and includes one when asked', () => {
    const seats = hall(['w...']);
    expect(labels(seats, request({ groupSize: 3 }))).toEqual(['A2 A3 A4']);
    expect(labels(seats, request({ groupSize: 3, wheelchairSpaces: 1 }))).toEqual(['A1 A2 A3']);
  });
});

describe('wheelchair fairness', () => {
  it('gives a group exactly as many wheelchair spaces as it asked for (found on real data)', () => {
    // Two wheelchair spaces then standard seats: one wheelchair user must not take both spaces.
    const result = recommend(hall(['ww....']), request({ groupSize: 3, wheelchairSpaces: 1 }));
    expect(result.recommendations.map((r) => r.labels.join(' '))).toEqual(['A2 A3 A4']);
  });

  it('builds clusters around the wheelchair space, never across the hall (found on real data)', () => {
    // Row A: one wheelchair space alone. Rows B–C free; best views are far back in row E.
    const seats = hall(['w|xxxxxx', '..xxxxx', '..xxxxx', 'xxxxxxx', '.......'], {
      view: (row) => (row === 4 ? 95 : 50),
    });
    const result = recommend(seats, request({ groupSize: 4, wheelchairSpaces: 1 }));
    expect(result.recommendations.length).toBeGreaterThan(0);
    for (const rec of result.recommendations) {
      expect(rec.labels).toContain('A1');
      expect(rec.labels.some((l) => l.startsWith('E'))).toBe(false);
    }
  });

  it('offers nothing rather than a "cluster" spread across the hall', () => {
    const result = recommend(hall(['.xxxxxxxx.']), request({ groupSize: 2 }));
    expect(result.recommendations).toEqual([]);
  });
});

describe('when no block is big enough', () => {
  it('suggests one row directly behind the other', () => {
    const seats = hall(['xx...xx', 'xx...xx']);
    const result = recommend(seats, request({ groupSize: 4 }));
    expect(result.fallbackUsed).toBe(true);
    const first = result.recommendations[0]!;
    expect(first.kind).toBe('SPLIT');
    expect(first.blocks.map((b) => b.rowLabel)).toEqual(['A', 'B']);
    expect(first.labels).toHaveLength(4);
    expect(first.reasons).toContain('One row directly behind the other');
  });

  it('suggests either side of an aisle', () => {
    const result = recommend(hall(['xx..|..xx']), request({ groupSize: 4 }));
    const aisle = result.recommendations.find((r) => r.reasons.includes('Either side of an aisle'));
    expect(aisle?.labels).toEqual(['A3', 'A4', 'A5', 'A6']);
  });

  it('ranks any comparable side-by-side option above a split', () => {
    const seats = hall(['....', '..x.', '..x.']);
    const result = recommend(seats, request({ groupSize: 4 }));
    expect(result.recommendations[0]!.kind).toBe('CONTIGUOUS');
  });

  it('falls back to seats close together in a fragmented hall', () => {
    const seats = hall(['.x.x.x', 'x.x.x.']);
    const result = recommend(seats, request({ groupSize: 3 }));
    expect(result.recommendations[0]!.kind).toBe('CLUSTER');
    expect(result.recommendations[0]!.labels).toHaveLength(3);
  });

  it('returns nothing rather than fewer seats than requested', () => {
    expect(recommend(hall(['.x.']), request({ groupSize: 3 })).recommendations).toEqual([]);
    expect(
      recommend(hall(['.x.x.']), request({ groupSize: 3, allowSplit: false })).recommendations,
    ).toEqual([]);
  });

  it('never splits a group of four or more into a single seat plus the rest', () => {
    expect(splitSizes(5)).toEqual([[3, 2]]);
    expect(splitSizes(3)).toEqual([[2, 1]]);
    expect(splitSizes(1)).toEqual([]);
  });
});

describe('ranking output', () => {
  it('limits results, ranks them and spreads them across the hall', () => {
    const seats = hall(['..........', '..........', '..........']);
    const result = recommend(seats, request({ groupSize: 2, limit: 4 }));
    expect(result.recommendations.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    const scores = result.recommendations.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const rows = result.recommendations.map((r) => r.blocks[0]!.rowLabel);
    expect(
      Math.max(...['A', 'B', 'C'].map((row) => rows.filter((r) => r === row).length)),
    ).toBeLessThanOrEqual(2);
  });

  it('is deterministic', () => {
    const seats = hall(['....x.....', '.x........'], {
      view: (row, x) => 80 - Math.abs(x) * 3 - row,
    });
    expect(recommend(seats, request({ groupSize: 3 }))).toEqual(
      recommend(seats, request({ groupSize: 3 })),
    );
  });
});

describe('TopN', () => {
  it('keeps the highest scores', () => {
    const top = new TopN<{ score: number }>(3);
    for (const score of [5, 1, 9, 3, 7, 2]) top.push({ score });
    expect(top.sorted().map((x) => x.score)).toEqual([9, 7, 5]);
  });
});

describe('properties (random halls)', () => {
  const seatChar = fc.constantFrom('.', '.', '.', 'x', 'p', '|', 'w');
  const hallArb = fc.array(
    fc.array(seatChar, { minLength: 1, maxLength: 14 }).map((cs) => cs.join('')),
    { minLength: 1, maxLength: 6 },
  );
  const requestArb = fc.record({
    groupSize: fc.integer({ min: 1, max: 6 }),
    allowSplit: fc.boolean(),
    wheelchairSpaces: fc.integer({ min: 0, max: 1 }),
    preference: fc.constantFrom('BEST_VIEW' as const, 'BALANCED' as const, 'LOWEST_PRICE' as const),
    limit: fc.integer({ min: 1, max: 6 }),
  });

  it('every recommendation is valid, complete and correctly ordered', () => {
    fc.assert(
      fc.property(hallArb, requestArb, (rows, raw) => {
        const req = request({
          ...raw,
          wheelchairSpaces: Math.min(raw.wheelchairSpaces, raw.groupSize),
        });
        const seats = hall(rows, { view: (row, x) => Math.round(80 - Math.abs(x) * 4 - row * 3) });
        const byId = new Map(seats.map((s) => [s.id, s]));
        const result = recommend(seats, req);

        expect(result.recommendations.length).toBeLessThanOrEqual(req.limit);
        const keys = new Set<string>();
        result.recommendations.forEach((rec, i) => {
          expect(rec.rank).toBe(i + 1);
          expect(rec.seatIds).toHaveLength(req.groupSize);
          expect(new Set(rec.seatIds).size).toBe(req.groupSize);
          const chosen = rec.seatIds.map((id) => byId.get(id)!);
          for (const seat of chosen) {
            expect(seat.available).toBe(true);
            if (seat.type === 'WHEELCHAIR_SPACE') expect(req.wheelchairSpaces).toBeGreaterThan(0);
          }
          expect(chosen.filter((s) => s.type === 'WHEELCHAIR_SPACE').length).toBe(
            req.wheelchairSpaces,
          );
          if (rec.kind === 'CONTIGUOUS') {
            expect(rec.blocks).toHaveLength(1);
          }
          if (!req.allowSplit) expect(rec.kind).toBe('CONTIGUOUS');
          if (rec.kind === 'CLUSTER') {
            // "Close together" must be true: no two members further apart than the cap.
            for (const p of chosen) {
              for (const q of chosen) {
                const d =
                  Math.hypot(p.x - q.x, p.z - q.z) + 0.5 * Math.abs(p.rowOrder - q.rowOrder);
                expect(d).toBeLessThanOrEqual(MAX_CLUSTER_SPREAD_M + 1e-9);
              }
            }
          }
          expect(rec.totalMinor).toBe(chosen.reduce((sum, s) => sum + s.priceMinor!, 0));
          const key = [...rec.seatIds].sort().join();
          expect(keys.has(key)).toBe(false);
          keys.add(key);
        });
        const scores = result.recommendations.map((r) => r.score);
        expect(scores).toEqual([...scores].sort((a, b) => b - a));
        expect(recommend(seats, req)).toEqual(result);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('performance', () => {
  it('recommends for a 3,000-seat hall quickly', () => {
    const rows = Array.from({ length: 40 }, (_, r) =>
      Array.from({ length: 75 }, (_, i) =>
        (r * 7 + i * 3) % 5 === 0 ? 'x' : i % 25 === 24 ? '.|' : '.',
      ).join(''),
    );
    const seats = hall(rows, { view: (row, x) => 90 - Math.abs(x) * 2 - row });
    expect(seats.length).toBeGreaterThanOrEqual(2900);
    for (const groupSize of [2, 6, 10]) {
      const started = performance.now();
      recommend(seats, request({ groupSize, limit: 5 }));
      expect(performance.now() - started).toBeLessThan(250);
    }
  });
});
