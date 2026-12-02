import { describe, expect, it } from 'vitest';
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

  it('counts the wall clock when the hut turns its clocks back', () => {
    expect(hikeDuration('2027-10-30T12:00', '2027-10-31T12:00')).toBe('1 day');
  });

  it('counts the wall clock when the hut turns its clocks forward', () => {
    expect(hikeDuration('2027-03-27T12:00', '2027-03-28T12:00')).toBe('1 day');
  });

  it('is null when the return is not after the departure', () => {
    expect(hikeDuration('2027-06-01T10:00', '2027-06-01T10:00')).toBeNull();
    expect(hikeDuration('2027-06-01T10:00', '2027-06-01T09:00')).toBeNull();
  });

  it('is null while a moment is incomplete', () => {
    expect(hikeDuration('2027-06-01T', '2027-06-02T10:00')).toBeNull();
  });
});
