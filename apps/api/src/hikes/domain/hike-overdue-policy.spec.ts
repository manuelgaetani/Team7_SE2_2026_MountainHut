import { describe, expect, it } from 'vitest';
import {
  HIKE_OVERDUE_CATCH_UP_HOURS,
  HIKE_OVERDUE_FIRST_HOUR,
  HIKE_OVERDUE_LAST_HOUR,
} from '@mountain-hut/shared';
import { planOverdueAlert } from './hike-overdue-policy.js';

// MH-24 black box: which OVERDUE alert is due for an open hike (R2, R4, R5).
// Story notes: 2 hours after the expected return the hiker is missing and an alert is sent, then
// one more after each following hour until 6 hours are reached. Issue #52: after a stop of the
// server a single alert is sent, the missed hours are recorded as skipped. Team decision: no alert
// for a hike expected back 24 hours ago or more.
// Partitions on the elapsed time: before the return, [0h, 2h), [2h, 6h], (6h, 24h), [24h, +inf).
// Partitions on the latest recorded hour: none, below the current hour, equal, above.

// TODO(MH-24-e2e): add Playwright E2E tests

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const RETURN = new Date('2026-12-11T17:00:00.000Z');
const after = (ms: number) => new Date(RETURN.getTime() + ms);

describe('planOverdueAlert', () => {
  it('uses the hours of the story notes and the 24-hour catch-up window', () => {
    expect(HIKE_OVERDUE_FIRST_HOUR).toBe(2);
    expect(HIKE_OVERDUE_LAST_HOUR).toBe(6);
    expect(HIKE_OVERDUE_CATCH_UP_HOURS).toBe(24);
  });

  describe('before the first alert', () => {
    it.each([
      ['before the expected return', -3 * HOUR],
      ['at the expected return', 0],
      ['1 hour after the return', HOUR],
      ['1 millisecond before the 2 hours (boundary)', 2 * HOUR - 1],
    ])('raises nothing %s', (_label, elapsed) => {
      expect(planOverdueAlert(RETURN, after(elapsed), null)).toBeNull();
    });
  });

  describe('first alert', () => {
    it('raises the 2-hour alert exactly 2 hours after the return (boundary)', () => {
      expect(planOverdueAlert(RETURN, after(2 * HOUR), null)).toEqual({
        hoursOverdue: 2,
        skippedHours: [],
      });
    });

    it('still raises the 2-hour alert at 2 h 59 min, counting whole hours', () => {
      expect(planOverdueAlert(RETURN, after(3 * HOUR - MINUTE), null)).toEqual({
        hoursOverdue: 2,
        skippedHours: [],
      });
    });
  });

  describe('one alert after each following hour', () => {
    it.each([3, 4, 5, 6])('raises the %i-hour alert after the previous one', (hour) => {
      expect(planOverdueAlert(RETURN, after(hour * HOUR), hour - 1)).toEqual({
        hoursOverdue: hour,
        skippedHours: [],
      });
    });

    it('raises nothing again during an hour already alerted', () => {
      expect(planOverdueAlert(RETURN, after(2 * HOUR + 30 * MINUTE), 2)).toBeNull();
      expect(planOverdueAlert(RETURN, after(4 * HOUR - 1), 3)).toBeNull();
    });

    it('raises nothing when a later hour is already recorded', () => {
      expect(planOverdueAlert(RETURN, after(3 * HOUR), 4)).toBeNull();
    });
  });

  describe('until 6 hours are reached', () => {
    it('raises nothing after the 6-hour alert, even hours later', () => {
      expect(planOverdueAlert(RETURN, after(6 * HOUR + MINUTE), 6)).toBeNull();
      expect(planOverdueAlert(RETURN, after(7 * HOUR), 6)).toBeNull();
      expect(planOverdueAlert(RETURN, after(20 * HOUR), 6)).toBeNull();
    });

    it('raises the 6-hour alert, not a 7-hour one, when the 6th hour was missed', () => {
      expect(planOverdueAlert(RETURN, after(7 * HOUR), 5)).toEqual({
        hoursOverdue: 6,
        skippedHours: [],
      });
    });
  });

  describe('after a stop of the server (#52)', () => {
    it('raises only the current hour and skips the missed ones', () => {
      expect(planOverdueAlert(RETURN, after(5 * HOUR), 2)).toEqual({
        hoursOverdue: 5,
        skippedHours: [3, 4],
      });
    });

    it('skips every hour from 2 when nothing was ever recorded', () => {
      expect(planOverdueAlert(RETURN, after(4 * HOUR + 10 * MINUTE), null)).toEqual({
        hoursOverdue: 4,
        skippedHours: [2, 3],
      });
    });

    it('raises the 6-hour alert and skips 2 to 5 for a hike found 10 hours late', () => {
      expect(planOverdueAlert(RETURN, after(10 * HOUR), null)).toEqual({
        hoursOverdue: 6,
        skippedHours: [2, 3, 4, 5],
      });
    });
  });

  describe('24-hour catch-up window', () => {
    it('still alerts 1 millisecond before the 24 hours (boundary)', () => {
      expect(planOverdueAlert(RETURN, after(24 * HOUR - 1), null)).toEqual({
        hoursOverdue: 6,
        skippedHours: [2, 3, 4, 5],
      });
    });

    it.each([
      ['exactly 24 hours after the return (boundary)', 24 * HOUR],
      ['25 hours after the return', 25 * HOUR],
      ['a week after the return', 7 * 24 * HOUR],
    ])('raises nothing %s', (_label, elapsed) => {
      expect(planOverdueAlert(RETURN, after(elapsed), null)).toBeNull();
      expect(planOverdueAlert(RETURN, after(elapsed), 3)).toBeNull();
    });
  });
});
