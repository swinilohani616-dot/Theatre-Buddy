import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inr, quote } from '../../test/checkout-fixtures';
import { PriceBreakdown } from './components';

describe('PriceBreakdown', () => {
  it('hides a zero tax line and says prices include GST', () => {
    render(<PriceBreakdown price={quote({ tax: inr(0) })} />);
    const breakdown = screen.getByLabelText('Price breakdown');
    expect(breakdown.textContent).not.toContain('Taxes');
    expect(screen.getByText('Ticket prices and the convenience fee include GST.')).toBeTruthy();
  });

  it('shows tax charged on top', () => {
    render(<PriceBreakdown price={quote({ tax: inr(13500) })} />);
    expect(screen.getByLabelText('Price breakdown').textContent).toContain('Taxes₹135.00');
    expect(screen.queryByText(/include GST/)).toBeNull();
  });
});
