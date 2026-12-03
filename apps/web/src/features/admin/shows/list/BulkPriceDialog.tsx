import type { AdminOperationsOptions, AdminShowListItem } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { ApiError } from '../../../../api/client';
import { commonVenue, parsePriceDraft, type PriceDraft } from '../model';
import { Dialog } from '../ui/Dialog';
import { PriceInputs } from '../ui/PriceInputs';

interface Props {
  shows: AdminShowListItem[];
  options: AdminOperationsOptions;
  saving: boolean;
  error: unknown;
  onSave: (prices: { categoryId: string; amountMinor: number }[]) => void;
  onClose: () => void;
}

/** The pricing grid for several shows of one theatre: only the categories filled in change. */
export function BulkPriceDialog({ shows, options, saving, error, onSave, onClose }: Props) {
  const venue = commonVenue(shows);
  const categories =
    'venueId' in venue
      ? (options.venues.find((v) => v.id === venue.venueId)?.categories ?? [])
      : [];
  const [draft, setDraft] = useState<PriceDraft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const submit = () => {
    const parsed = parsePriceDraft(draft);
    setErrors(parsed.errors);
    if (Object.keys(parsed.errors).length > 0) return;
    if (parsed.prices.length === 0) {
      setFormError('Enter a price for at least one category.');
      return;
    }
    setFormError(null);
    onSave(parsed.prices);
  };

  return (
    <Dialog
      title={`Edit prices of ${shows.length} ${shows.length === 1 ? 'show' : 'shows'}`}
      onClose={onClose}
    >
      {'error' in venue ? (
        <InlineAlert tone="danger" title={venue.error} />
      ) : (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <PriceInputs
            categories={categories}
            draft={draft}
            errors={errors}
            onChange={setDraft}
            hint="Leave a category empty to keep its current price."
          />
          {formError && <InlineAlert tone="danger" title={formError} />}
          {error !== null && error !== undefined && (
            <InlineAlert
              tone="danger"
              title={error instanceof ApiError ? error.message : 'The prices could not be saved.'}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save prices'}
            </Button>
          </div>
        </form>
      )}
      {'error' in venue && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </Dialog>
  );
}
