import { describe, expect, it } from 'vitest';
import { decideHikeCompletion } from './hike-completion-policy.js';

// MH-22 R3, R4, R5: a hike is marked as completed once. Before its departure (hut local time)
// this cancels it; from the departure on, it is a safe arrival. A departure in the current minute
// has already come (issue #53, as for MH-20).

const open = (departureAt = '2026-11-28T08:00') => ({
  departureAt,
  completedAt: null,
  cancelled: false,
});

describe('decideHikeCompletion', () => {
  describe('an open hike', () => {
    it('is cancelled one minute before the departure', () => {
      expect(decideHikeCompletion(open(), '2026-11-28T07:59')).toEqual({
        ok: true,
        cancelled: true,
      });
    });

    it('is cancelled days before the departure', () => {
      expect(decideHikeCompletion(open(), '2026-11-20T12:00')).toEqual({
        ok: true,
        cancelled: true,
      });
    });

    it('is completed, not cancelled, in the minute of the departure', () => {
      expect(decideHikeCompletion(open(), '2026-11-28T08:00')).toEqual({
        ok: true,
        cancelled: false,
      });
    });

    it('is completed while it is under way', () => {
      expect(decideHikeCompletion(open(), '2026-11-28T13:00')).toEqual({
        ok: true,
        cancelled: false,
      });
    });

    it('is completed after the expected return: a late hiker confirms the safe arrival', () => {
      expect(decideHikeCompletion(open(), '2026-11-29T09:00')).toEqual({
        ok: true,
        cancelled: false,
      });
    });

    it('is cancelled in the last minute before a departure at midnight', () => {
      expect(decideHikeCompletion(open('2026-11-29T00:00'), '2026-11-28T23:59')).toEqual({
        ok: true,
        cancelled: true,
      });
    });

    it('compares the moments across a change of year', () => {
      expect(decideHikeCompletion(open('2027-01-01T00:30'), '2026-12-31T23:59')).toEqual({
        ok: true,
        cancelled: true,
      });
    });
  });

  describe('a hike already closed', () => {
    it('cannot be completed again', () => {
      const hike = {
        departureAt: '2026-11-28T08:00',
        completedAt: '2026-11-28T15:00:00.000Z',
        cancelled: false,
      };
      expect(decideHikeCompletion(hike, '2026-11-28T16:00')).toEqual({
        ok: false,
        reason: 'ALREADY_COMPLETED',
      });
    });

    it('cannot be completed once cancelled, even after the departure', () => {
      const hike = {
        departureAt: '2026-11-28T08:00',
        completedAt: '2026-11-27T18:00:00.000Z',
        cancelled: true,
      };
      expect(decideHikeCompletion(hike, '2026-11-28T09:00')).toEqual({
        ok: false,
        reason: 'ALREADY_CANCELLED',
      });
    });

    it('cannot be cancelled again before the departure: the closure is checked first', () => {
      const hike = {
        departureAt: '2026-11-28T08:00',
        completedAt: '2026-11-27T18:00:00.000Z',
        cancelled: true,
      };
      expect(decideHikeCompletion(hike, '2026-11-27T20:00')).toEqual({
        ok: false,
        reason: 'ALREADY_CANCELLED',
      });
    });
  });
});
