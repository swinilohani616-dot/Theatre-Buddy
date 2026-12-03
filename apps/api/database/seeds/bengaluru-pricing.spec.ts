import { describe, expect, it } from 'vitest';
import { dayOfWeek, isWeekendShow, seatPriceMinor, seatPriceRupees } from './bengaluru-pricing.js';

// 2026-12-07 is a Monday; 2026-12-04 a Friday; 2026-12-05 a Saturday.
const MON = '2026-12-07';
const FRI = '2026-12-04';
const SAT = '2026-12-05';
const band = { weekday: 300, weekend: 400 };
const multiplex = (date: string, time: string) => ({ date, time, dynamicPricing: true });

describe('Bengaluru price rules', () => {
  it('knows the days', () => {
    expect([MON, FRI, SAT].map(dayOfWeek)).toEqual([1, 5, 6]);
  });

  it('treats Friday evening to Sunday as the weekend', () => {
    expect(isWeekendShow(FRI, '16:55')).toBe(false);
    expect(isWeekendShow(FRI, '17:00')).toBe(true);
    expect(isWeekendShow(SAT, '09:00')).toBe(true);
    expect(isWeekendShow('2026-12-06', '22:30')).toBe(true);
    expect(isWeekendShow(MON, '20:00')).toBe(false);
  });

  it('applies the weekday afternoon price as researched', () => {
    expect(seatPriceRupees(band, multiplex(MON, '14:00'))).toBe(300);
  });

  it('adds 10 % for weekday evenings and takes 10 % off mornings', () => {
    expect(seatPriceRupees(band, multiplex(MON, '18:00'))).toBe(330);
    expect(seatPriceRupees(band, multiplex(MON, '09:30'))).toBe(270);
  });

  it('uses the weekend band without the evening uplift', () => {
    expect(seatPriceRupees(band, multiplex(SAT, '21:00'))).toBe(400);
    expect(seatPriceRupees(band, multiplex(SAT, '10:00'))).toBe(360);
    expect(seatPriceRupees(band, multiplex(FRI, '19:00'))).toBe(400);
  });

  it('keeps single-screen prices flat', () => {
    const balcony = { weekday: 180, weekend: 200 };
    expect(seatPriceRupees(balcony, { date: MON, time: '10:30', dynamicPricing: false })).toBe(180);
    expect(seatPriceRupees(balcony, { date: MON, time: '21:00', dynamicPricing: false })).toBe(180);
    expect(seatPriceRupees(balcony, { date: SAT, time: '21:00', dynamicPricing: false })).toBe(200);
  });

  it('rounds to ₹10, returns paise, and does not apply the stayed ₹200 cap', () => {
    expect(seatPriceRupees({ weekday: 255, weekend: 255 }, multiplex(MON, '14:00'))).toBe(260);
    expect(seatPriceMinor(band, multiplex(MON, '14:00'))).toBe(30_000);
    expect(
      seatPriceRupees({ weekday: 750, weekend: 950 }, multiplex(MON, '14:00')),
    ).toBeGreaterThan(200);
  });
});
