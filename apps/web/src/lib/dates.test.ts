import { describe, expect, it } from 'vitest';
import { dateLong, fromIsoDate, isIsoDate, momentLabel, toIsoDate } from './dates.ts';

describe('isIsoDate', () => {
  it('accepts a real calendar date', () => {
    expect(isIsoDate('2026-11-04')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
  });

  it.each(['2026-02-31', '2026-13-01', '2026-11-4', '04/11/2026', '', 'today'])(
    'rejects "%s"',
    (value) => {
      expect(isIsoDate(value)).toBe(false);
    },
  );

  it.each([null, undefined, 20261104, {}])('rejects the non-string %s', (value) => {
    expect(isIsoDate(value)).toBe(false);
  });
});

describe('fromIsoDate and toIsoDate', () => {
  it('are the inverse of each other', () => {
    expect(toIsoDate(fromIsoDate('2026-11-04'))).toBe('2026-11-04');
  });
});

describe('dateLong', () => {
  it('writes the weekday and the month in full', () => {
    expect(dateLong(fromIsoDate('2026-11-15'))).toBe('Sunday 15 November');
    expect(dateLong(fromIsoDate('2026-01-01'))).toBe('Thursday 1 January');
  });
});

describe('momentLabel (MH-14)', () => {
  // Local times, as the hiker reads them: Thursday 17 December 2026, 15:00.
  const now = new Date(2026, 11, 17, 15, 0);
  const at = (day: number, hours: number, minutes: number) =>
    new Date(2026, 11, day, hours, minutes).toISOString();

  it('says today, yesterday or the day, with the time', () => {
    expect(momentLabel(at(17, 10, 42), now)).toBe('Today, 10:42');
    expect(momentLabel(at(16, 18, 5), now)).toBe('Yesterday, 18:05');
    expect(momentLabel(at(14, 9, 30), now)).toBe('Mon 14 Dec, 09:30');
  });
});
