import { formatMoney, type AdminShowDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { ApiError } from '../../../../api/client';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { canEditPrices, paiseToRupees, parsePriceDraft, type PriceDraft } from '../model';
import { PriceInputs } from '../ui/PriceInputs';

interface Props {
  show: AdminShowDetail;
  saving: boolean;
  error: unknown;
  onSave: (prices: { categoryId: string; amountMinor: number }[], done: () => void) => void;
}

const draftOf = (show: AdminShowDetail): PriceDraft =>
  Object.fromEntries(show.prices.map((p) => [p.categoryId, paiseToRupees(p.amountMinor)]));

/** This show's price per seat category, editable while sales have not closed. */
export function ShowPricesCard({ show, saving, error, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PriceDraft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const editable = show.canManage && canEditPrices(show.status);
  const priceOf = new Map(show.prices.map((p) => [p.categoryId, p.amountMinor]));

  const save = () => {
    const parsed = parsePriceDraft(draft);
    setErrors(parsed.errors);
    if (Object.keys(parsed.errors).length > 0) return;
    if (parsed.prices.length === 0) {
      setFormError('Enter at least one price.');
      return;
    }
    setFormError(null);
    onSave(parsed.prices, () => setEditing(false));
  };

  return (
    <section
      aria-labelledby="prices-heading"
      className="flex flex-col gap-3 rounded-lg bg-house-900 p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="prices-heading" className="text-lg font-semibold">
          Prices
        </h2>
        {editable && !editing && (
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(draftOf(show));
              setEditing(true);
            }}
          >
            Edit prices
          </Button>
        )}
      </div>
      {editing ? (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <PriceInputs
            categories={show.categories}
            draft={draft}
            errors={errors}
            onChange={setDraft}
            hint="An empty category has no price (its seats cannot be sold)."
          />
          {formError && <InlineAlert tone="danger" title={formError} />}
          {error !== null && error !== undefined && (
            <InlineAlert
              tone="danger"
              title={error instanceof ApiError ? error.message : 'The prices could not be saved.'}
            />
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save prices'}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <ul className="grid gap-x-10 gap-y-1 text-sm sm:grid-cols-2">
          {show.categories.map((c) => {
            const amount = priceOf.get(c.id);
            return (
              <li key={c.id} className="flex justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3 rounded-sm"
                    style={{ backgroundColor: c.colorHex }}
                  />
                  {c.name}
                </span>
                <span className="tabular">
                  {amount === undefined
                    ? 'No price'
                    : formatMoney({ amountMinor: amount, currency: show.currency })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
