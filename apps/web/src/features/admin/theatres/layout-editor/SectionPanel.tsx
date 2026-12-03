import type { LayoutSpec, SectionSpec } from '@theatre-buddy/contracts';
import { Button } from '../../../../design-system/Button';
import { NumberField, SelectField, TextInput } from './fields';
import { RowEditor } from './RowEditor';
import { RowGenerator } from './RowGenerator';
import {
  appendRow,
  MAX_ROWS_PER_SECTION,
  nextFreeLabel,
  removeRow,
  updateRow,
  updateSection,
} from './spec-builder';
import type { FieldErrors } from './validation';

const FLOORS = [
  { value: '0', label: 'Ground floor (stalls)' },
  { value: '1', label: 'First floor (balcony)' },
  { value: '2', label: 'Second floor' },
];

interface Props {
  spec: LayoutSpec;
  index: number;
  categories: { value: string; label: string }[];
  errors: FieldErrors;
  rowErrors: FieldErrors;
  activeRow: string | null;
  onChange: (spec: LayoutSpec) => void;
  onRemove: () => void;
}

/**
 * One section (a band of rows sharing spacing, rake and curve): its settings, the row
 * generator and the rows. Sections on floor 1+ are balconies (drawn as their own band on
 * the 2D plan and raised in 3D).
 */
export function SectionPanel({
  spec,
  index,
  categories,
  errors,
  rowErrors,
  activeRow,
  onChange,
  onRemove,
}: Props) {
  const section = spec.sections[index]!;
  const path = `sections.${index}`;
  const set = (patch: Partial<SectionSpec>) => onChange(updateSection(spec, index, patch));
  const num = (
    key: keyof Pick<
      SectionSpec,
      | 'firstRowDistanceM'
      | 'rowPitchM'
      | 'seatWidthM'
      | 'aisleWidthM'
      | 'startElevationM'
      | 'riserM'
    >,
    label: string,
    hint?: string,
  ) => (
    <NumberField
      path={`${path}.${key}`}
      label={label}
      hint={hint}
      value={section[key]}
      onChange={(value) => set({ [key]: value })}
      error={errors[`${path}.${key}`]}
    />
  );

  return (
    <section
      aria-labelledby={`${path}-title`}
      className="flex flex-col gap-4 rounded-lg border border-house-700 bg-house-900 p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${path}-title`} className="font-display text-xl font-bold">
          {section.name || `Section ${index + 1}`}
          {section.floorLevel > 0 && (
            <span className="ml-2 text-sm font-normal text-projector-muted">
              (floor {section.floorLevel})
            </span>
          )}
        </h3>
        <Button
          variant="ghost"
          className="px-2 py-1"
          disabled={spec.sections.length <= 1}
          onClick={onRemove}
        >
          Remove section
        </Button>
      </header>
      {errors[`${path}.rows`] && <p className="text-sm text-danger">{errors[`${path}.rows`]}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <TextInput
          path={`${path}.name`}
          label="Name"
          value={section.name}
          onChange={(name) => set({ name })}
          error={errors[`${path}.name`]}
        />
        <TextInput
          path={`${path}.code`}
          label="Code"
          value={section.code}
          uppercase
          onChange={(code) => set({ code })}
          error={errors[`${path}.code`]}
        />
        <SelectField
          path={`${path}.floorLevel`}
          label="Floor"
          value={String(section.floorLevel)}
          options={FLOORS}
          onChange={(value) => set({ floorLevel: Number(value) })}
        />
        {num('firstRowDistanceM', 'First row distance (m)', 'From the screen')}
        {num('rowPitchM', 'Row pitch (m)', 'Back to back')}
        {num('seatWidthM', 'Seat width (m)')}
        {num('aisleWidthM', 'Aisle width (m)')}
        {num('startElevationM', 'Start elevation (m)', 'First row floor height')}
        {num('riserM', 'Riser (m)', 'Rise per row')}
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2 text-xs font-medium text-projector-muted">
            <input
              type="checkbox"
              checked={section.curveRadiusM !== null}
              onChange={(e) => set({ curveRadiusM: e.target.checked ? 20 : null })}
            />
            Curved rows
          </label>
          {section.curveRadiusM !== null && (
            <NumberField
              path={`${path}.curveRadiusM`}
              label="Curve radius (m)"
              value={section.curveRadiusM}
              step={1}
              onChange={(curveRadiusM) => set({ curveRadiusM })}
              error={errors[`${path}.curveRadiusM`]}
            />
          )}
        </div>
      </div>

      <RowGenerator
        path={path}
        sectionName={section.name || `section ${index + 1}`}
        defaultLabel={section.rows[0]?.label ?? nextFreeLabel(spec)}
        categories={categories}
        onGenerate={(rows) => set({ rows })}
      />

      <div>
        <h4 className="mb-2 text-sm font-semibold">Rows ({section.rows.length}, front to back)</h4>
        <ul className="flex flex-col gap-2">
          {section.rows.map((row, rowIndex) => {
            const rowPath = `${path}.rows.${rowIndex}`;
            return (
              <RowEditor
                key={rowIndex}
                row={row}
                path={rowPath}
                categories={categories}
                errors={errors}
                rowError={rowErrors[rowPath]}
                active={activeRow === row.label}
                canRemove={section.rows.length > 1}
                onChange={(next) => onChange(updateRow(spec, index, rowIndex, () => next))}
                onRemove={() => onChange(removeRow(spec, index, rowIndex))}
              />
            );
          })}
        </ul>
        <Button
          variant="secondary"
          className="mt-2 px-3 py-1.5"
          disabled={section.rows.length >= MAX_ROWS_PER_SECTION}
          onClick={() => onChange(appendRow(spec, index))}
        >
          Add a row
        </Button>
      </div>
    </section>
  );
}
