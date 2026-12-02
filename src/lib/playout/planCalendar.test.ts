import { describe, expect, it } from 'vitest';
import { addDays, calendarWeeks, datesBetween, weekNumber } from './planCalendar';

describe('planner calendar', () => {
  it('starts on the Monday of this week and has the week numbers', () => {
    const weeks = calendarWeeks('2026-12-02');
    expect(weeks[0]).toMatchObject({ number: 49, dates: expect.arrayContaining(['2026-11-30', '2026-12-02', '2026-12-06']) });
    expect(weeks[0].dates[0]).toBe('2026-11-30');
    expect(weeks).toHaveLength(27);
    expect(new Set(weeks.flatMap(week => week.dates)).size).toBe(27 * 7);
  });

  it('numbers the weeks around New Year', () => {
    expect(['2026-12-31', '2027-01-03', '2027-01-04', '2025-12-29'].map(weekNumber)).toEqual([53, 53, 1, 1]);
  });

  it('counts by the calendar where the clock changes', () => {
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
    expect(weekNumber('2027-03-28')).toBe(12);
    expect(weekNumber('2027-03-29')).toBe(13);
  });

  it('gives a range in both directions', () => {
    expect(datesBetween('2026-12-30', '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(datesBetween('2027-01-01', '2026-12-30')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  });
});
