import { createHash } from 'node:crypto';
import type { LayoutSpec } from '@theatre-buddy/contracts';
import {
  computeViewMetrics,
  generateLayout,
  validateLayout,
  viewScore,
  type LayoutIssue,
} from '@theatre-buddy/venue-geometry';
import { and, eq, max, sql } from 'drizzle-orm';
import {
  hallLayouts,
  halls,
  layoutElements,
  layoutRows,
  layoutSections,
  screens,
  seatCategories,
  seats,
} from '../../../database/schema/index.js';
import type { DbOrTx } from '../../platform/database/database.js';
import { DomainError } from '../../platform/http/domain-error.js';

/**
 * Layout persistence as plain functions over a transaction, shared by the API services
 * and the seed runner so both create layouts in exactly the same way.
 */

const SEAT_INSERT_CHUNK = 500;

/** Geometry issues plus the one check that needs the database: categories must exist. */
export type StoredLayoutIssue = Omit<LayoutIssue, 'code'> & {
  code: LayoutIssue['code'] | 'UNKNOWN_CATEGORY';
};

export interface CreatedLayout {
  id: string;
  version: number;
  seatCount: number;
}

/**
 * Generates seats from the spec, validates them, computes view metrics, and stores a new
 * DRAFT version for the hall. Any geometry problem rejects the whole layout with
 * LAYOUT_INVALID and the list of issues, so nothing half-valid is ever saved.
 */
export async function createLayoutVersion(
  tx: DbOrTx,
  input: { hallId: string; venueId: string; spec: LayoutSpec; createdBy: string | null },
): Promise<CreatedLayout> {
  const generated = generateLayout(input.spec);
  const issues: StoredLayoutIssue[] = validateLayout(generated, input.spec);

  const categoryRows = await tx
    .select({ id: seatCategories.id, code: seatCategories.code })
    .from(seatCategories)
    .where(eq(seatCategories.venueId, input.venueId));
  const categoryIds = new Map(categoryRows.map((c) => [c.code, c.id]));
  const unknown = [...new Set(generated.seats.map((s) => s.category))].filter(
    (code) => !categoryIds.has(code),
  );
  if (unknown.length) {
    issues.push({
      code: 'UNKNOWN_CATEGORY',
      message: `Unknown seat categories for this theatre: ${unknown.join(', ')}`,
      seats: [],
    });
  }
  if (issues.length) {
    throw new DomainError('LAYOUT_INVALID', { detail: issues[0]!.message, meta: { issues } });
  }

  const metrics = computeViewMetrics(generated);

  // Lock the hall so two concurrent drafts cannot claim the same version number.
  await tx.select({ id: halls.id }).from(halls).where(eq(halls.id, input.hallId)).for('update');
  const [{ latest } = { latest: null }] = await tx
    .select({ latest: max(hallLayouts.version) })
    .from(hallLayouts)
    .where(eq(hallLayouts.hallId, input.hallId));
  const version = (latest ?? 0) + 1;

  const [layout] = await tx
    .insert(hallLayouts)
    .values({
      hallId: input.hallId,
      version,
      widthM: generated.hall.widthM,
      depthM: generated.hall.depthM,
      heightM: generated.hall.heightM,
      spec: input.spec,
      geometryHash: createHash('sha256').update(JSON.stringify(generated)).digest('hex'),
      seatCount: generated.seats.length,
      createdBy: input.createdBy,
    })
    .returning({ id: hallLayouts.id });
  const layoutId = layout!.id;

  await tx.insert(screens).values({
    layoutId,
    screenType: generated.screen.type,
    widthM: generated.screen.widthM,
    heightM: generated.screen.heightM,
    bottomElevationM: generated.screen.bottomElevationM,
    curvatureRadiusM: generated.screen.curvatureRadiusM,
  });

  const sectionRows = await tx
    .insert(layoutSections)
    .values(
      generated.sections.map((s) => ({
        layoutId,
        code: s.code,
        name: s.name,
        floorLevel: s.floorLevel,
        sortOrder: s.sortOrder,
      })),
    )
    .returning({ id: layoutSections.id, code: layoutSections.code });
  const sectionIds = new Map(sectionRows.map((s) => [s.code, s.id]));

  const rowRecords = await tx
    .insert(layoutRows)
    .values(
      generated.rows.map((r) => ({
        layoutId,
        sectionId: sectionIds.get(r.sectionCode)!,
        label: r.label,
        sortOrder: r.sortOrder,
        floorElevationM: r.floorElevationM,
        zM: r.zM,
        curveRadiusM: r.curveRadiusM,
      })),
    )
    .returning({ id: layoutRows.id, label: layoutRows.label });
  const rowIds = new Map(rowRecords.map((r) => [r.label, r.id]));

  const seatValues = generated.seats.map((s, i) => ({
    layoutId,
    sectionId: sectionIds.get(s.sectionCode)!,
    rowId: rowIds.get(s.rowLabel)!,
    categoryId: categoryIds.get(s.category)!,
    seatNumber: s.number,
    displayLabel: s.label,
    seatIndexInRow: s.indexInRow,
    segmentNo: s.segment,
    xM: s.position.x,
    yM: s.position.y,
    zM: s.position.z,
    rotationYDeg: s.rotationYDeg,
    widthM: s.widthM,
    depthM: s.depthM,
    eyeHeightM: s.eyeHeightM,
    seatType: s.seatType,
    isSellable: s.sellable,
    viewScore: viewScore(metrics[i]!),
    viewMetrics: metrics[i]!,
  }));
  for (let i = 0; i < seatValues.length; i += SEAT_INSERT_CHUNK) {
    await tx.insert(seats).values(seatValues.slice(i, i + SEAT_INSERT_CHUNK));
  }

  if (generated.elements.length) {
    await tx.insert(layoutElements).values(
      generated.elements.map((e) => ({
        layoutId,
        elementType: e.type,
        box: e.box,
        blocksView: e.blocksView,
      })),
    );
  }

  return { id: layoutId, version, seatCount: generated.seats.length };
}

/**
 * Publishes a draft and makes it the hall's active layout for new shows. The previously
 * active layout is archived: still immutable (existing shows keep using it), just no
 * longer offered for new shows.
 */
export async function publishLayout(tx: DbOrTx, layoutId: string): Promise<{ hallId: string }> {
  const [layout] = await tx
    .select()
    .from(hallLayouts)
    .where(eq(hallLayouts.id, layoutId))
    .for('update');
  if (!layout) throw new DomainError('NOT_FOUND', { detail: 'Layout not found.' });
  if (layout.status !== 'DRAFT') {
    throw new DomainError('LAYOUT_NOT_EDITABLE', {
      detail: `This layout is already ${layout.status.toLowerCase()}.`,
    });
  }
  const [hall] = await tx.select().from(halls).where(eq(halls.id, layout.hallId)).for('update');
  await tx
    .update(hallLayouts)
    .set({ status: 'PUBLISHED', publishedAt: sql`now()` })
    .where(eq(hallLayouts.id, layoutId));
  if (hall?.activeLayoutId && hall.activeLayoutId !== layoutId) {
    await tx
      .update(hallLayouts)
      .set({ status: 'ARCHIVED' })
      .where(and(eq(hallLayouts.id, hall.activeLayoutId), eq(hallLayouts.status, 'PUBLISHED')));
  }
  await tx.update(halls).set({ activeLayoutId: layoutId }).where(eq(halls.id, layout.hallId));
  return { hallId: layout.hallId };
}

/** Creates the show's seat inventory: one AVAILABLE row per sellable seat (docs/03 §6). */
export async function materializeShowSeats(
  tx: DbOrTx,
  showId: string,
  layoutId: string,
): Promise<number> {
  const result = await tx.execute(sql`
    INSERT INTO show_seats (show_id, seat_id, category_id, status)
    SELECT ${showId}, s.id, s.category_id, 'AVAILABLE'
    FROM seats s WHERE s.layout_id = ${layoutId} AND s.is_sellable
    ON CONFLICT DO NOTHING`);
  return result.rowCount ?? 0;
}

/** Category ids used by a layout's sellable seats: every one needs a price before sales open. */
export async function layoutCategoryIds(tx: DbOrTx, layoutId: string): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: seats.categoryId })
    .from(seats)
    .where(and(eq(seats.layoutId, layoutId), eq(seats.isSellable, true)));
  return rows.map((r) => r.id);
}
