import { describe, expect, it } from 'vitest';
import { addDays, dayFromNumber, dayNumber, dayRange, daysBetween, formatDayCompact, formatDayLong, formatDayShort, isDay, msUntilNextDay, utcDay } from '../../src/shared/dates';

describe('UTC days', () => {
  it('rolls over exactly at 00:00:00.000 UTC', () => {
    const lastMs = Date.parse('2026-12-03T23:59:59.999Z');
    expect(utcDay(lastMs)).toBe('2026-12-03');
    expect(utcDay(lastMs + 1)).toBe('2026-12-04');
  });

  it('ignores the local time zone of a timestamp', () => {
    // 8 pm in Toronto on Dec 1 is already Dec 2 in UTC.
    expect(utcDay(Date.parse('2026-12-01T20:00:00-05:00'))).toBe('2026-12-02');
    // Just after midnight in Auckland on Dec 2 is still Dec 1 in UTC.
    expect(utcDay(Date.parse('2026-12-02T00:30:00+13:00'))).toBe('2026-12-01');
  });

  it('counts the time left until the next day', () => {
    expect(msUntilNextDay(Date.parse('2026-12-03T23:59:30Z'))).toBe(30_000);
    expect(msUntilNextDay(Date.parse('2026-12-03T00:00:00Z'))).toBe(86_400_000);
  });

  it('accepts only real YYYY-MM-DD dates', () => {
    expect(isDay('2026-12-01')).toBe(true);
    expect(isDay('2028-02-29')).toBe(true);
    for (const bad of ['2027-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-12-32', '2026-1-5', '26-12-01', '2026/12/01', 'today', '', ' 2026-12-01', '2026-12-01T00:00:00Z', null, undefined, 20261201]) {
      expect(isDay(bad), String(bad)).toBe(false);
    }
  });

  it('does date arithmetic across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-01', '2026-12-14')).toBe(13);
    expect(dayRange('2026-12-30', 4)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(dayFromNumber(dayNumber('2026-12-01'))).toBe('2026-12-01');
    expect(dayNumber('2026-12-02') - dayNumber('2026-12-01')).toBe(1);
    expect(() => dayNumber('2026-02-30')).toThrow();
  });

  it('formats dates the same way everywhere', () => {
    expect(formatDayShort('2026-12-01')).toBe('Tue, Dec 1, 2026');
    expect(formatDayLong('2026-12-01')).toBe('Tuesday, December 1');
    expect(formatDayCompact('2027-01-15')).toBe('Jan 15');
  });
});
