import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FormatChooser } from './FormatChooser';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Book tickets
      </button>
      <FormatChooser
        open={open}
        title="Ramayana"
        language="Hindi"
        formats={['2D', '3D', 'IMAX', '4DX']}
        hrefFor={(format) => `/shows-of/ramayana${format ? `?format=${format}` : ''}`}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function renderHarness() {
  const router = createMemoryRouter([{ path: '*', element: <Harness /> }]);
  render(<RouterProvider router={router} />);
  return router;
}

describe('FormatChooser', () => {
  it('lists each format with a link, plus every format', () => {
    renderHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Book tickets' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a format' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByText('Ramayana, Hindi')).toBeTruthy();
    expect(
      within(dialog)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      '/shows-of/ramayana?format=2D',
      '/shows-of/ramayana?format=3D',
      '/shows-of/ramayana?format=IMAX',
      '/shows-of/ramayana?format=4DX',
      '/shows-of/ramayana',
    ]);
  });

  it('keeps Tab inside and closes on Escape or the close button, returning focus', () => {
    renderHarness();
    const opener = screen.getByRole('button', { name: 'Book tickets' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const links = within(dialog).getAllByRole('link');
    expect(document.activeElement).toBe(close); // first focusable item

    links.at(-1)!.focus();
    fireEvent.keyDown(links.at(-1)!, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(links.at(-1));

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);

    fireEvent.click(opener);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
