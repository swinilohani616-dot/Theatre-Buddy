import type { RowSpec } from '@theatre-buddy/contracts';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../../design-system/Button';
import { generateRows, MAX_ROWS_PER_SECTION, parseBlockList, rowLabelIndex } from './spec-builder';

interface Props {
  /** Section path, e.g. `sections.0`: keeps field ids unique per section. */
  path: string;
  sectionName: string;
  defaultLabel: string;
  categories: { value: string; label: string }[];
  onGenerate: (rows: RowSpec[]) => void;
}

interface Errors {
  rowCount?: string;
  firstLabel?: string;
  blocks?: string;
}

/**
 * The row generator (docs/09 Phase 8): row count, seats per block (an aisle between
 * blocks), category and seat type. Spacing, rake and curve are the section's own settings.
 * Generating replaces the section's rows; the preview shows the result immediately.
 */
export function RowGenerator({ path, sectionName, defaultLabel, categories, onGenerate }: Props) {
  const id = useId();
  const [rowCount, setRowCount] = useState('8');
  const [firstLabel, setFirstLabel] = useState(defaultLabel);
  const [blocks, setBlocks] = useState('4, 10, 4');
  const [category, setCategory] = useState(categories[0]?.value ?? '');
  const [seatType, setSeatType] = useState<'STANDARD' | 'RECLINER'>('STANDARD');
  const [errors, setErrors] = useState<Errors>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const count = Number(rowCount);
    const blockList = parseBlockList(blocks);
    const next: Errors = {};
    if (!Number.isInteger(count) || count < 1 || count > MAX_ROWS_PER_SECTION) {
      next.rowCount = `Enter 1 to ${MAX_ROWS_PER_SECTION} rows`;
    }
    if (!/^[A-Z]{1,3}$/.test(firstLabel) || rowLabelIndex(firstLabel) < 0) {
      next.firstLabel = 'Use 1–3 capital letters (no I or O)';
    }
    if (!blockList) next.blocks = 'Enter seats per block, such as 4, 10, 4 (up to 6 blocks)';
    setErrors(next);
    if (Object.keys(next).length > 0 || !blockList) return;
    onGenerate(
      generateRows({ rowCount: count, firstLabel, blocks: blockList, category, seatType }),
    );
  }

  const field = (name: keyof Errors) => ({
    id: `${id}-${name}`,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${id}-${name}-error` : undefined,
  });
  const error = (name: keyof Errors) =>
    errors[name] && (
      <p id={`${id}-${name}-error`} className="text-xs text-danger">
        {errors[name]}
      </p>
    );
  const input =
    'w-full rounded-md border border-house-600 bg-house-800 px-2.5 py-1.5 text-sm text-projector';

  return (
    <form
      onSubmit={submit}
      aria-label={`Row generator for ${sectionName}`}
      data-path={path}
      className="rounded-md border border-dashed border-house-600 p-3"
      noValidate
    >
      <p className="mb-2 text-sm font-semibold">Row generator</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-rowCount`} className="text-xs text-projector-muted">
            Rows
          </label>
          <input
            {...field('rowCount')}
            type="number"
            min={1}
            max={MAX_ROWS_PER_SECTION}
            value={rowCount}
            onChange={(e) => setRowCount(e.target.value)}
            className={input}
          />
          {error('rowCount')}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-firstLabel`} className="text-xs text-projector-muted">
            First row
          </label>
          <input
            {...field('firstLabel')}
            value={firstLabel}
            onChange={(e) => setFirstLabel(e.target.value.toUpperCase())}
            className={input}
          />
          {error('firstLabel')}
        </div>
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
          <label htmlFor={`${id}-blocks`} className="text-xs text-projector-muted">
            Seats per block
          </label>
          <input
            {...field('blocks')}
            value={blocks}
            onChange={(e) => setBlocks(e.target.value)}
            className={input}
          />
          {error('blocks')}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-category`} className="text-xs text-projector-muted">
            Category
          </label>
          <select
            id={`${id}-category`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={input}
          >
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-seatType`} className="text-xs text-projector-muted">
            Seats
          </label>
          <select
            id={`${id}-seatType`}
            value={seatType}
            onChange={(e) => setSeatType(e.target.value as 'STANDARD' | 'RECLINER')}
            className={input}
          >
            <option value="STANDARD">Standard</option>
            <option value="RECLINER">Recliners</option>
          </select>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" className="px-3 py-1.5">
          Generate rows
        </Button>
        <p className="text-xs text-projector-muted">Replaces the rows of {sectionName}.</p>
      </div>
    </form>
  );
}
