import { SCREEN_TYPES, type LayoutSpec } from '@theatre-buddy/contracts';
import { NumberField, SelectField } from './fields';
import { setScreenType } from './spec-builder';
import type { FieldErrors } from './validation';

const SCREEN_LABELS: Record<(typeof SCREEN_TYPES)[number], string> = {
  FLAT: 'Flat',
  CURVED: 'Curved',
  IMAX: 'IMAX',
};

interface Props {
  spec: LayoutSpec;
  errors: FieldErrors;
  onChange: (spec: LayoutSpec) => void;
}

/** Room size and screen (type, size, elevation, curvature). All lengths in metres. */
export function HallScreenPanel({ spec, errors, onChange }: Props) {
  const hall = (patch: Partial<LayoutSpec['hall']>) =>
    onChange({ ...spec, hall: { ...spec.hall, ...patch } });
  const screen = (patch: Partial<LayoutSpec['screen']>) =>
    onChange({ ...spec, screen: { ...spec.screen, ...patch } });

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="mb-2 font-semibold">Hall (metres)</legend>
        <div className="grid grid-cols-3 gap-3">
          <NumberField
            path="hall.widthM"
            label="Width"
            value={spec.hall.widthM}
            onChange={(widthM) => hall({ widthM })}
            error={errors['hall.widthM']}
            step={0.5}
          />
          <NumberField
            path="hall.depthM"
            label="Depth"
            value={spec.hall.depthM}
            onChange={(depthM) => hall({ depthM })}
            error={errors['hall.depthM']}
            step={0.5}
          />
          <NumberField
            path="hall.heightM"
            label="Height"
            value={spec.hall.heightM}
            onChange={(heightM) => hall({ heightM })}
            error={errors['hall.heightM']}
            step={0.5}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 font-semibold">Screen</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <SelectField
            path="screen.type"
            label="Type"
            value={spec.screen.type}
            onChange={(type) =>
              onChange({
                ...spec,
                screen: setScreenType(spec.screen, type as LayoutSpec['screen']['type']),
              })
            }
            options={SCREEN_TYPES.map((t) => ({ value: t, label: SCREEN_LABELS[t] }))}
          />
          <NumberField
            path="screen.widthM"
            label="Width"
            value={spec.screen.widthM}
            onChange={(widthM) => screen({ widthM })}
            error={errors['screen.widthM']}
            step={0.5}
          />
          <NumberField
            path="screen.heightM"
            label="Height"
            value={spec.screen.heightM}
            onChange={(heightM) => screen({ heightM })}
            error={errors['screen.heightM']}
            step={0.5}
          />
          <NumberField
            path="screen.bottomElevationM"
            label="Elevation"
            hint="Bottom edge above the floor"
            value={spec.screen.bottomElevationM}
            onChange={(bottomElevationM) => screen({ bottomElevationM })}
            error={errors['screen.bottomElevationM']}
            step={0.1}
          />
          {spec.screen.type !== 'FLAT' && (
            <NumberField
              path="screen.curvatureRadiusM"
              label="Curvature radius"
              value={spec.screen.curvatureRadiusM ?? Number.NaN}
              onChange={(curvatureRadiusM) => screen({ curvatureRadiusM })}
              error={errors['screen.curvatureRadiusM']}
              step={1}
            />
          )}
        </div>
      </fieldset>
    </div>
  );
}
