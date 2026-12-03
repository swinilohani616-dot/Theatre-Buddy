import { TextField } from '../../../../design-system/TextField';
import type { PriceDraft } from '../model';

interface PriceInputsProps {
  categories: { id: string; name: string }[];
  draft: PriceDraft;
  errors: Record<string, string>;
  onChange: (draft: PriceDraft) => void;
  hint?: string;
}

/** One rupee input per seat category (the pricing grid). */
export function PriceInputs({ categories, draft, errors, onChange, hint }: PriceInputsProps) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">Prices (₹ per seat)</legend>
      {hint && <p className="text-sm text-projector-muted">{hint}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {categories.map((category) => (
          <TextField
            key={category.id}
            label={category.name}
            inputMode="decimal"
            value={draft[category.id] ?? ''}
            error={errors[category.id]}
            onChange={(event) => onChange({ ...draft, [category.id]: event.target.value })}
          />
        ))}
      </div>
    </fieldset>
  );
}
