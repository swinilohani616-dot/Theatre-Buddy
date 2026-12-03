import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatDate,
  formatDuration,
  formatTime,
  relativeDayLabel,
  todayIn,
  upcomingDates,
} from './format';

describe('format helpers', () => {
  it("shows times in the theatre's time zone regardless of the device", () => {
    const iso = '2026-12-20T18:00:00Z';
    expect(formatTime(iso, 'Asia/Kolkata')).toBe('11:30 pm');
    expect(formatTime(iso, 'Europe/London')).toBe('6:00 pm');
  });

  it('formats calendar dates without shifting the day', () => {
    expect(formatDate('2026-12-20')).toBe('Sun, 20 Dec');
  });

  it('formats durations', () => {
    expect(formatDuration(128)).toBe('2h 8m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(45)).toBe('45m');
  });

  it('works out local "today" and upcoming dates across month ends', () => {
    const now = new Date('2026-12-31T20:00:00Z'); // already 1 Jan in India
    expect(todayIn('Asia/Kolkata', now)).toBe('2027-01-01');
    expect(upcomingDates('Europe/London', 3, now)).toEqual([
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('labels today and tomorrow', () => {
    const now = new Date('2026-12-20T06:00:00Z');
    expect(relativeDayLabel('2026-12-20', 'Asia/Kolkata', now)).toBe('Today');
    expect(relativeDayLabel('2026-12-21', 'Asia/Kolkata', now)).toBe('Tomorrow');
    expect(relativeDayLabel('2026-12-24', 'Asia/Kolkata', now)).toBe('Thu, 24 Dec');
  });
});
