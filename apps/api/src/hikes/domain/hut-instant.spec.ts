import { describe, expect, it } from 'vitest';
import { localMoment } from './hike-registration-policy.js';
import { instantOf } from './hut-instant.js';

// MH-24 white box: the expected return is a moment of the hut's wall clock; the alerts count real
// hours from the real instant of that moment (R2). instantOf is the inverse of localMoment,
// including the daylight saving switches of Europe/Rome (last Sunday of March and of October).

const ROME = 'Europe/Rome';

describe('instantOf', () => {
  it('maps a winter moment of the hut (UTC+1)', () => {
    expect(instantOf('2026-12-11T18:00', ROME).toISOString()).toBe('2026-12-11T17:00:00.000Z');
  });

  it('maps a summer moment of the hut (UTC+2)', () => {
    expect(instantOf('2026-07-01T18:00', ROME).toISOString()).toBe('2026-07-01T16:00:00.000Z');
  });

  it('maps a moment across midnight to the previous day in UTC', () => {
    expect(instantOf('2026-12-12T00:30', ROME).toISOString()).toBe('2026-12-11T23:30:00.000Z');
  });

  it('is the identity in UTC', () => {
    expect(instantOf('2026-12-11T18:00', 'UTC').toISOString()).toBe('2026-12-11T18:00:00.000Z');
  });

  it('handles an offset that is not a whole hour', () => {
    // India is UTC+5:30 all year.
    expect(instantOf('2026-12-11T18:00', 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-11T12:30:00.000Z',
    );
  });

  it.each(['2026-01-15T09:15', '2026-03-29T01:59', '2026-03-29T03:00', '2026-10-25T03:00'])(
    'is the inverse of localMoment for %s',
    (moment) => {
      expect(localMoment(instantOf(moment, ROME), ROME)).toBe(moment);
    },
  );

  describe('daylight saving switches', () => {
    it('maps the last minute before the spring switch to winter time', () => {
      // 29 March 2026: at 02:00 the clocks go forward to 03:00.
      expect(instantOf('2026-03-29T01:59', ROME).toISOString()).toBe('2026-03-29T00:59:00.000Z');
    });

    it('maps the first moment after the spring switch to summer time', () => {
      expect(instantOf('2026-03-29T03:00', ROME).toISOString()).toBe('2026-03-29T01:00:00.000Z');
    });

    it('maps a moment skipped in spring to one hour later on the wall clock', () => {
      // 02:30 does not exist: it counts as 03:30 summer time.
      expect(instantOf('2026-03-29T02:30', ROME).toISOString()).toBe('2026-03-29T01:30:00.000Z');
    });

    it('maps a moment that happens twice in autumn to its second occurrence', () => {
      // 25 October 2026: at 03:00 the clocks go back to 02:00, so 02:30 happens at 00:30 UTC
      // (summer time) and again at 01:30 UTC (winter time).
      expect(instantOf('2026-10-25T02:30', ROME).toISOString()).toBe('2026-10-25T01:30:00.000Z');
    });

    it('maps the moments around the autumn switch with the offset they have', () => {
      expect(instantOf('2026-10-25T01:59', ROME).toISOString()).toBe('2026-10-24T23:59:00.000Z');
      expect(instantOf('2026-10-25T03:00', ROME).toISOString()).toBe('2026-10-25T02:00:00.000Z');
    });
  });
});
