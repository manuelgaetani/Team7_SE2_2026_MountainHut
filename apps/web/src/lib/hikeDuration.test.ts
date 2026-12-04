import { describe, expect, it, vi } from 'vitest';
import { hikeDuration } from './hikeDuration.ts';

// MH-20: the recap of the registration says how long the hiker expects to be away. The two
// moments are the hut's local wall clock, so the count must not depend on the time zone of the
// browser or on a daylight saving switch between them.

describe('hikeDuration', () => {
  it('counts hours and minutes of a day hike', () => {
    expect(hikeDuration('2027-06-01T08:00', '2027-06-01T10:30')).toBe('2 h 30 min');
  });

  it('leaves out the minutes of a hike that lasts whole hours', () => {
    expect(hikeDuration('2027-06-01T08:00', '2027-06-01T17:00')).toBe('9 h');
  });

  it('counts the days of a hike that ends on a later day', () => {
    expect(hikeDuration('2027-06-01T08:00', '2027-06-02T12:00')).toBe('1 day 4 h');
  });

  it('uses the plural for two days or more', () => {
    expect(hikeDuration('2027-06-01T08:00', '2027-06-03T08:00')).toBe('2 days');
  });

  // The runner's time zone is whatever the machine has (UTC on CI), so each daylight saving case
  // is asked in several zones: the answer must be the same in all of them, including the one
  // where the switch happens.
  const inZone = (zone: string, read: () => string | null): string | null => {
    vi.stubEnv('TZ', zone);
    try {
      return read();
    } finally {
      vi.unstubAllEnvs();
    }
  };
  const ZONES = ['Europe/Rome', 'UTC', 'America/New_York'];

  it('counts the wall clock when the hut turns its clocks back', () => {
    const read = () => hikeDuration('2027-10-30T12:00', '2027-10-31T12:00');
    expect(ZONES.map((zone) => inZone(zone, read))).toEqual(['1 day', '1 day', '1 day']);
  });

  it('counts the wall clock when the hut turns its clocks forward', () => {
    const read = () => hikeDuration('2027-03-27T12:00', '2027-03-28T12:00');
    expect(ZONES.map((zone) => inZone(zone, read))).toEqual(['1 day', '1 day', '1 day']);
  });

  it('is null when the return is not after the departure', () => {
    expect(hikeDuration('2027-06-01T10:00', '2027-06-01T10:00')).toBeNull();
    expect(hikeDuration('2027-06-01T10:00', '2027-06-01T09:00')).toBeNull();
  });

  it('is null while a moment is incomplete', () => {
    expect(hikeDuration('2027-06-01T', '2027-06-02T10:00')).toBeNull();
  });
});
