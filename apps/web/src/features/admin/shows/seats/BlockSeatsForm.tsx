import { SEAT_BLOCK_REASONS, type SeatBlockReason } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Button } from '../../../../design-system/Button';
import { TextField } from '../../../../design-system/TextField';
import { BLOCK_REASON_LABEL } from '../model';
import { SelectField } from '../ui/SelectField';

interface Props {
  blockable: number;
  unblockable: number;
  busy: boolean;
  onBlock: (reason: SeatBlockReason, note: string) => void;
  onUnblock: () => void;
  onClear: () => void;
}

/** Block or unblock the selected seats (house seats, broken seats) with a reason. */
export function BlockSeatsForm({
  blockable,
  unblockable,
  busy,
  onBlock,
  onUnblock,
  onClear,
}: Props) {
  const [reason, setReason] = useState<SeatBlockReason>('HOUSE_SEAT');
  const [note, setNote] = useState('');
  return (
    <form
      aria-label="Block seats"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (blockable > 0) onBlock(reason, note.trim());
      }}
    >
      <SelectField
        label="Reason"
        value={reason}
        options={SEAT_BLOCK_REASONS.map((r) => ({ value: r, label: BLOCK_REASON_LABEL[r] }))}
        onChange={(event) => setReason(event.target.value as SeatBlockReason)}
      />
      <TextField
        label="Note (optional)"
        value={note}
        maxLength={200}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || blockable === 0}>
          Block {blockable} {blockable === 1 ? 'seat' : 'seats'}
        </Button>
        <Button variant="secondary" disabled={busy || unblockable === 0} onClick={onUnblock}>
          Unblock {unblockable} {unblockable === 1 ? 'seat' : 'seats'}
        </Button>
        <Button variant="ghost" onClick={onClear}>
          Clear selection
        </Button>
      </div>
    </form>
  );
}
