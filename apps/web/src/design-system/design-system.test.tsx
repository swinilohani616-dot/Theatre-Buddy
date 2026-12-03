import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { Sheet } from './Sheet';
import { QueryError } from './States';

describe('QueryError', () => {
  it('offers a retry for failures a retry can fix', () => {
    const onRetry = vi.fn();
    render(
      <QueryError
        error={new ApiError({ code: 'NETWORK_ERROR', message: 'x' })}
        onRetry={onRetry}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('explains a 403 without a retry button', () => {
    render(
      <QueryError
        error={new ApiError({ code: 'FORBIDDEN', status: 403, message: 'Not your theatre.' })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("You don't have access to this")).toBeTruthy();
    expect(screen.getByText('Not your theatre.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

function SheetDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Choose seats
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="How many seats?">
        <button type="button">1</button>
        <button type="button">2</button>
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('is a labelled modal dialog that traps focus, closes on Escape and restores focus', () => {
    render(<SheetDemo />);
    const opener = screen.getByRole('button', { name: 'Choose seats' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'How many seats?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '1' }));

    // Tab from the last control wraps to the first (the close button).
    screen.getByRole('button', { name: '2' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
