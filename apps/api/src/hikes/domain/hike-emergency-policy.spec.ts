import { describe, expect, it } from 'vitest';
import { decideEmergencyAccess } from './hike-emergency-policy.js';

// MH-25 R2, R3: the emergency details are open only while the hike is overdue, i.e. still open
// 2 hours after its expected return (MH-24 rule), and closed again once the hiker closes it.

const EXPECTED_RETURN = new Date('2026-12-16T14:00:00.000Z');
const HOUR = 60 * 60 * 1000;
// The time that many milliseconds after the expected return.
const after = (ms: number) => new Date(EXPECTED_RETURN.getTime() + ms);

const open = { completedAt: null, cancelled: false };
const completed = { completedAt: '2026-12-16T15:00:00.000Z', cancelled: false };
const cancelled = { completedAt: '2026-12-15T18:00:00.000Z', cancelled: true };

describe('decideEmergencyAccess', () => {
  describe('an open hike (R2)', () => {
    it.each([
      ['hours before the expected return', -5 * HOUR],
      ['at the expected return', 0],
      ['1 hour after it', HOUR],
      ['1 millisecond before the 2 hours', 2 * HOUR - 1],
    ])('is refused as not overdue %s', (_case, ms) => {
      expect(decideEmergencyAccess(open, EXPECTED_RETURN, after(ms))).toEqual({
        ok: false,
        reason: 'NOT_OVERDUE',
      });
    });

    it.each([
      ['exactly 2 hours after the expected return', 2 * HOUR],
      ['after the 6 hours of the last MH-24 alert', 7 * HOUR],
      ['after the 24 hours MH-24 looks back', 25 * HOUR],
      ['weeks later: there is no upper limit', 30 * 24 * HOUR],
    ])('is an emergency %s', (_case, ms) => {
      expect(decideEmergencyAccess(open, EXPECTED_RETURN, after(ms))).toEqual({ ok: true });
    });
  });

  describe('a hike the hiker closed (R3)', () => {
    it.each([
      ['before the 2 hours', HOUR],
      ['after the 2 hours', 3 * HOUR],
    ])('is refused as completed %s', (_case, ms) => {
      expect(decideEmergencyAccess(completed, EXPECTED_RETURN, after(ms))).toEqual({
        ok: false,
        reason: 'COMPLETED',
      });
    });

    // A cancelled hike has a closing time too: the cancellation is the reason to give.
    it.each([
      ['before the 2 hours', HOUR],
      ['after the 2 hours', 3 * HOUR],
    ])('is refused as cancelled, not as completed, %s', (_case, ms) => {
      expect(decideEmergencyAccess(cancelled, EXPECTED_RETURN, after(ms))).toEqual({
        ok: false,
        reason: 'CANCELLED',
      });
    });
  });
});
