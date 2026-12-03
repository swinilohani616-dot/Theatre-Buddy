import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { upcomingDates } from '../../lib/format';
import { DateStrip } from './DateStrip';

const TZ = 'Asia/Kolkata';

function Harness({ onSelect }: { onSelect?: (date: string) => void }) {
  const dates = upcomingDates(TZ, 7);
  const [selected, setSelected] = useState(dates[0]!);
  return (
    <DateStrip
      dates={dates}
      selected={selected}
      timeZone={TZ}
      onSelect={(date) => {
        setSelected(date);
        onSelect?.(date);
      }}
    />
  );
}

describe('DateStrip', () => {
  it('shows seven days with day name, date and month, today first', () => {
    render(<Harness />);
    const group = screen.getByRole('group', { name: 'Choose a date' });
    const buttons = group.querySelectorAll('button');
    expect(buttons).toHaveLength(7);
    expect(buttons[0]!.getAttribute('aria-label')).toMatch(/^Today, \w+day, \d{1,2} \w+$/);
    expect(buttons[1]!.getAttribute('aria-label')).toMatch(/^Tomorrow, /);
    expect(buttons[0]!.textContent).toMatch(/^Today\d{1,2}\w{3}$/);
    expect(buttons[0]!.getAttribute('aria-current')).toBe('date');
  });

  it('is one tab stop; arrows, Home and End move and choose', () => {
    const chosen: string[] = [];
    render(<Harness onSelect={(d) => chosen.push(d)} />);
    const buttons = [...screen.getByRole('group').querySelectorAll('button')];
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);

    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1]!.getAttribute('aria-current')).toBe('date');
    expect(buttons[1]!.tabIndex).toBe(0);

    fireEvent.keyDown(buttons[1]!, { key: 'End' });
    expect(document.activeElement).toBe(buttons[6]);
    fireEvent.keyDown(buttons[6]!, { key: 'ArrowRight' }); // stays on the last day
    expect(document.activeElement).toBe(buttons[6]);
    fireEvent.keyDown(buttons[6]!, { key: 'Home' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[0]);

    const dates = upcomingDates(TZ, 7);
    expect(chosen).toEqual([dates[1], dates[6], dates[6], dates[0], dates[0]]);
  });

  it('chooses a day on click', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Tomorrow, / }));
    expect(screen.getByRole('button', { name: /^Tomorrow, / }).getAttribute('aria-current')).toBe(
      'date',
    );
  });
});
