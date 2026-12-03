import { ELEMENT_TYPES, type ElementSpec, type LayoutSpec } from '@theatre-buddy/contracts';
import { Button } from '../../../../design-system/Button';
import { NumberField, SelectField } from './fields';
import { newObstruction, removeElement, updateElement } from './spec-builder';
import type { FieldErrors } from './validation';

const TYPE_LABELS: Record<(typeof ELEMENT_TYPES)[number], string> = {
  PILLAR: 'Pillar',
  WALL: 'Wall',
  RAILING: 'Railing',
  BALCONY_EDGE: 'Balcony edge',
  STAIRS: 'Stairs',
  EXIT: 'Exit',
};

interface Props {
  spec: LayoutSpec;
  errors: FieldErrors;
  onChange: (spec: LayoutSpec) => void;
}

/**
 * Pillars and other obstructions. Position is the centre on the plan (x across, z from the
 * screen) and the floor height it stands on; size is width × depth × height. Elements that
 * block the view lower the view score of the seats behind them.
 */
export function ObstructionsPanel({ spec, errors, onChange }: Props) {
  const add = (type: 'PILLAR' | 'RAILING') =>
    onChange({
      ...spec,
      elements: [
        ...spec.elements,
        newObstruction(spec, type, {
          // Near the left wall, halfway back: clear of the default seating blocks.
          x: -Math.round((spec.hall.widthM / 2 - 0.6) * 10) / 10,
          z: Math.round(spec.hall.depthM * 5) / 10,
        }),
      ],
    });

  return (
    <div className="flex flex-col gap-3">
      {spec.elements.length === 0 ? (
        <p className="text-sm text-projector-muted">No pillars or obstructions.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {spec.elements.map((element, index) => (
            <ElementRow
              key={index}
              element={element}
              index={index}
              errors={errors}
              onChange={(next) => onChange(updateElement(spec, index, next))}
              onRemove={() => onChange(removeElement(spec, index))}
            />
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="px-3 py-1.5" onClick={() => add('PILLAR')}>
          Add pillar
        </Button>
        <Button variant="secondary" className="px-3 py-1.5" onClick={() => add('RAILING')}>
          Add other obstruction
        </Button>
      </div>
    </div>
  );
}

function ElementRow({
  element,
  index,
  errors,
  onChange,
  onRemove,
}: {
  element: ElementSpec;
  index: number;
  errors: FieldErrors;
  onChange: (element: ElementSpec) => void;
  onRemove: () => void;
}) {
  const path = `elements.${index}`;
  const box = (key: keyof ElementSpec['box'], label: string) => (
    <NumberField
      path={`${path}.box.${key}`}
      label={label}
      value={element.box[key]}
      step={0.1}
      onChange={(value) => onChange({ ...element, box: { ...element.box, [key]: value } })}
      error={errors[`${path}.box.${key}`]}
    />
  );
  return (
    <li className="rounded-md border border-house-700 p-3">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        <SelectField
          path={`${path}.type`}
          label={`Obstruction ${index + 1}`}
          value={element.type}
          options={ELEMENT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
          onChange={(type) => onChange({ ...element, type: type as ElementSpec['type'] })}
        />
        {box('x', 'Across, x (m)')}
        {box('z', 'From screen, z (m)')}
        {box('y', 'Floor height (m)')}
        {box('w', 'Width (m)')}
        {box('d', 'Depth (m)')}
        {box('h', 'Height (m)')}
        <div className="flex items-end gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={element.blocksView}
              onChange={(e) => onChange({ ...element, blocksView: e.target.checked })}
            />
            Blocks the view
          </label>
        </div>
      </div>
      <Button variant="ghost" className="mt-2 px-2 py-1" onClick={onRemove}>
        Remove obstruction {index + 1}
      </Button>
    </li>
  );
}
