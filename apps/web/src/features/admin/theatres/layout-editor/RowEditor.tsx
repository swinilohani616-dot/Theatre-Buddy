import { SEAT_TYPES, type RowSpec } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Button } from '../../../../design-system/Button';
import { NumberField, SelectField, TextInput } from './fields';
import {
  addBlock,
  addWheelchairSpaces,
  MAX_BLOCKS_PER_ROW,
  parseSeatNumbers,
  removeBlock,
  removeWheelchairSpaces,
  rowSeatCount,
  setRowSeatType,
  updateBlock,
} from './spec-builder';
import type { FieldErrors } from './validation';

export const SEAT_TYPE_LABELS: Record<(typeof SEAT_TYPES)[number], string> = {
  STANDARD: 'Standard',
  RECLINER: 'Recliner',
  WHEELCHAIR_SPACE: 'Wheelchair space',
  COMPANION: 'Companion seat',
};

interface Props {
  row: RowSpec;
  /** `sections.i.rows.j`: prefix of every field path in this row. */
  path: string;
  categories: { value: string; label: string }[];
  errors: FieldErrors;
  /** A geometry issue that involves this row's seats. */
  rowError: string | undefined;
  /** Highlighted from the preview (a seat of this row was clicked). */
  active: boolean;
  canRemove: boolean;
  onChange: (row: RowSpec) => void;
  onRemove: () => void;
}

const hasErrorUnder = (errors: FieldErrors, path: string) =>
  Object.keys(errors).some((key) => key === path || key.startsWith(`${path}.`));

/**
 * One row: a one-line summary with quick actions (wheelchair spaces, recliner row), and an
 * expandable block editor. Rows with a field error open by themselves so the error shows.
 */
export function RowEditor({
  row,
  path,
  categories,
  errors,
  rowError,
  active,
  canRemove,
  onChange,
  onRemove,
}: Props) {
  const [open, setOpen] = useState(false);
  const expanded = open || hasErrorUnder(errors, path);
  const wheelchair = row.blocks
    .filter((b) => b.seatType === 'WHEELCHAIR_SPACE')
    .reduce((sum, b) => sum + b.seats, 0);
  const recliner = row.blocks.some((b) => b.seatType === 'RECLINER');
  const joined = row.unsellableSeats.join(', ');
  const [unsellableText, setUnsellableText] = useState(joined);
  const [syncedText, setSyncedText] = useState(joined);
  // Rows replaced from outside (generator, another version): show their seats.
  if (joined !== syncedText) {
    setSyncedText(joined);
    if (parseSeatNumbers(unsellableText)?.join(', ') !== joined) setUnsellableText(joined);
  }
  const unsellableValid = parseSeatNumbers(unsellableText) !== null;

  return (
    <li
      id={`layout-row-${path.replaceAll('.', '-')}`}
      className={`rounded-md border p-3 ${
        active ? 'border-aisle' : rowError ? 'border-danger/70' : 'border-house-700'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-24 font-semibold">
          Row {row.label || '?'}{' '}
          <span className="text-sm font-normal text-projector-muted">
            {rowSeatCount(row)} seats · {row.blocks.map((b) => b.seats).join(' + ')}
          </span>
        </p>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {recliner && <span className="rounded-sm bg-house-800 px-2 py-0.5">Recliner</span>}
          {wheelchair > 0 && (
            <span className="rounded-sm bg-house-800 px-2 py-0.5">{wheelchair} wheelchair</span>
          )}
          {row.unsellableSeats.length > 0 && (
            <span className="rounded-sm bg-house-800 px-2 py-0.5">
              {row.unsellableSeats.length} not for sale
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap gap-1">
          {wheelchair > 0 ? (
            <Button
              variant="ghost"
              className="px-2 py-1"
              onClick={() => onChange(removeWheelchairSpaces(row))}
            >
              Remove wheelchair spaces
            </Button>
          ) : (
            <Button
              variant="ghost"
              className="px-2 py-1"
              disabled={row.blocks.length + 2 > MAX_BLOCKS_PER_ROW}
              onClick={() => onChange(addWheelchairSpaces(row, 2, 'both'))}
              aria-label={`Add wheelchair spaces to row ${row.label}`}
            >
              + Wheelchair spaces
            </Button>
          )}
          <Button
            variant="ghost"
            className="px-2 py-1"
            aria-pressed={recliner}
            onClick={() => onChange(setRowSeatType(row, recliner ? 'STANDARD' : 'RECLINER'))}
            aria-label={`Recliner row ${row.label}`}
          >
            Recliners
          </Button>
          <Button
            variant="ghost"
            className="px-2 py-1"
            aria-expanded={expanded}
            onClick={() => setOpen(!expanded)}
            aria-label={`${expanded ? 'Close' : 'Edit'} row ${row.label}`}
          >
            {expanded ? 'Close' : 'Edit'}
          </Button>
        </div>
      </div>
      {rowError && <p className="mt-1 text-xs text-danger">{rowError}</p>}

      {expanded && (
        <div className="mt-3 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <TextInput
              path={`${path}.label`}
              label="Row label"
              value={row.label}
              uppercase
              onChange={(label) => onChange({ ...row, label })}
              error={errors[`${path}.label`]}
            />
            <NumberField
              path={`${path}.offsetXM`}
              label="Offset (m)"
              hint="Shift for staggered rows"
              value={row.offsetXM}
              step={0.05}
              onChange={(offsetXM) => onChange({ ...row, offsetXM })}
              error={errors[`${path}.offsetXM`]}
            />
            <TextInput
              path={`${path}.unsellableSeats`}
              label="Seats not for sale"
              placeholder="e.g. 1, 14"
              className="col-span-2"
              value={unsellableText}
              onChange={(text) => {
                setUnsellableText(text);
                const numbers = parseSeatNumbers(text);
                if (numbers) onChange({ ...row, unsellableSeats: numbers });
              }}
              error={
                unsellableValid
                  ? errors[`${path}.unsellableSeats`]
                  : 'Use seat numbers separated by commas'
              }
            />
          </div>
          <ol className="flex flex-col gap-2" aria-label={`Blocks of row ${row.label}`}>
            {row.blocks.map((block, index) => {
              const blockPath = `${path}.blocks.${index}`;
              return (
                <li key={index} className="grid grid-cols-[5rem_1fr_1fr_auto] items-end gap-2">
                  <NumberField
                    path={`${blockPath}.seats`}
                    label={`Block ${index + 1} seats`}
                    value={block.seats}
                    step={1}
                    min={1}
                    onChange={(seats) => onChange(updateBlock(row, index, { seats }))}
                    error={errors[`${blockPath}.seats`]}
                  />
                  <SelectField
                    path={`${blockPath}.category`}
                    label="Category"
                    value={block.category}
                    options={withCurrent(categories, block.category)}
                    onChange={(category) => onChange(updateBlock(row, index, { category }))}
                    error={errors[`${blockPath}.category`]}
                  />
                  <SelectField
                    path={`${blockPath}.seatType`}
                    label="Seat type"
                    value={block.seatType}
                    options={SEAT_TYPES.map((t) => ({ value: t, label: SEAT_TYPE_LABELS[t] }))}
                    onChange={(seatType) =>
                      onChange(
                        updateBlock(row, index, { seatType: seatType as typeof block.seatType }),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    className="px-2 py-1.5"
                    disabled={row.blocks.length <= 1}
                    onClick={() => onChange(removeBlock(row, index))}
                    aria-label={`Remove block ${index + 1} of row ${row.label}`}
                  >
                    Remove
                  </Button>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="px-3 py-1.5"
              disabled={row.blocks.length >= MAX_BLOCKS_PER_ROW}
              onClick={() => onChange(addBlock(row))}
            >
              Add block (with an aisle)
            </Button>
            <Button
              variant="ghost"
              className="px-3 py-1.5"
              disabled={!canRemove}
              onClick={onRemove}
            >
              Delete row {row.label}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Keeps an unknown category selectable, so the select shows what the spec really says. */
function withCurrent(options: { value: string; label: string }[], current: string) {
  return options.some((o) => o.value === current)
    ? options
    : [...options, { value: current, label: `${current} (unknown)` }];
}
