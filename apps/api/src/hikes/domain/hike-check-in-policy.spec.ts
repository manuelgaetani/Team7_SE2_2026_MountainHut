import { describe, expect, it } from 'vitest';
import { decideHikeCheckIn } from './hike-check-in-policy.js';

// MH-21: a hike can be checked in from its planned departure, its own minute included, until its
// expected return, excluded. Moments are the hut's local time, 'YYYY-MM-DDTHH:MM'.

const DEPARTURE = '2026-11-28T08:00';
const RETURN = '2026-11-28T17:30';

describe('decideHikeCheckIn', () => {
  describe('before the departure', () => {
    it.each([
      ['the day before', '2026-11-27T08:00'],
      ['an hour before', '2026-11-28T07:00'],
      ['one minute before (last invalid value)', '2026-11-28T07:59'],
    ])('refuses %s as not started', (_case, now) => {
      expect(decideHikeCheckIn(DEPARTURE, RETURN, now)).toEqual({
        ok: false,
        reason: 'NOT_STARTED',
      });
    });
  });

  describe('between the departure and the return', () => {
    it.each([
      ['at the minute of the departure (first valid value)', '2026-11-28T08:00'],
      ['one minute after the departure', '2026-11-28T08:01'],
      ['in the middle of the hike', '2026-11-28T12:00'],
      ['one minute before the return (last valid value)', '2026-11-28T17:29'],
    ])('accepts %s', (_case, now) => {
      expect(decideHikeCheckIn(DEPARTURE, RETURN, now)).toEqual({ ok: true });
    });
  });

  describe('from the return on', () => {
    it.each([
      ['at the minute of the return (first invalid value)', '2026-11-28T17:30'],
      ['one minute after the return', '2026-11-28T17:31'],
      ['the day after', '2026-11-29T09:00'],
    ])('refuses %s as already ended', (_case, now) => {
      expect(decideHikeCheckIn(DEPARTURE, RETURN, now)).toEqual({
        ok: false,
        reason: 'ALREADY_ENDED',
      });
    });
  });

  describe('a hike over several days', () => {
    const departure = '2026-12-31T22:00';
    const ret = '2027-01-02T10:00';

    it('accepts a moment on a following day, across the new year', () => {
      expect(decideHikeCheckIn(departure, ret, '2027-01-01T03:00')).toEqual({ ok: true });
    });

    it('refuses a moment earlier in the day of the departure', () => {
      expect(decideHikeCheckIn(departure, ret, '2026-12-31T21:59')).toEqual({
        ok: false,
        reason: 'NOT_STARTED',
      });
    });

    it('refuses the return minute on the last day', () => {
      expect(decideHikeCheckIn(departure, ret, '2027-01-02T10:00')).toEqual({
        ok: false,
        reason: 'ALREADY_ENDED',
      });
    });
  });

  // The registration refuses a return not after the departure; if one ever got stored, the
  // departure check comes first, so nothing can be accepted.
  describe('a hike with the return at the departure (error guessing)', () => {
    it('refuses before the departure as not started', () => {
      expect(decideHikeCheckIn(DEPARTURE, DEPARTURE, '2026-11-28T07:59')).toEqual({
        ok: false,
        reason: 'NOT_STARTED',
      });
    });

    it('refuses the departure minute as already ended', () => {
      expect(decideHikeCheckIn(DEPARTURE, DEPARTURE, DEPARTURE)).toEqual({
        ok: false,
        reason: 'ALREADY_ENDED',
      });
    });
  });
});
