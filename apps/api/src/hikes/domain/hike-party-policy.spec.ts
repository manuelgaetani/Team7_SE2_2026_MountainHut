import { describe, expect, it } from 'vitest';
import { decideHikePartyChange } from './hike-party-policy.js';

// MH-23 (story clarification): the party can be given and changed until the hike starts (R5).
// A hike starts at its planned departure: the departure minute itself is already too late.
// A completed or cancelled hike (MH-22) is closed, whatever the time.

const hike = (patch: { completedAt?: string | null; cancelled?: boolean } = {}) => ({
  departureAt: '2026-11-28T08:00',
  completedAt: null,
  cancelled: false,
  ...patch,
});

describe('decideHikePartyChange', () => {
  describe('time (BVA on the departure)', () => {
    it.each(['2026-11-27T19:00', '2026-11-28T07:58', '2026-11-28T07:59'])(
      'allows the change before the departure (%s)',
      (now) => {
        expect(decideHikePartyChange(hike(), now)).toEqual({ ok: true });
      },
    );

    it.each(['2026-11-28T08:00', '2026-11-28T08:01', '2026-11-29T10:00'])(
      'refuses the change once the departure has come (%s)',
      (now) => {
        expect(decideHikePartyChange(hike(), now)).toEqual({ ok: false, reason: 'STARTED' });
      },
    );
  });

  describe('closed hikes', () => {
    it('refuses a completed hike', () => {
      const completed = hike({ completedAt: '2026-11-28T15:00:00.000Z' });
      expect(decideHikePartyChange(completed, '2026-11-28T16:00')).toEqual({
        ok: false,
        reason: 'COMPLETED',
      });
    });

    it('refuses a cancelled hike, also before its departure', () => {
      const cancelled = hike({ completedAt: '2026-11-27T18:00:00.000Z', cancelled: true });
      expect(decideHikePartyChange(cancelled, '2026-11-27T19:00')).toEqual({
        ok: false,
        reason: 'CANCELLED',
      });
    });

    it('says closed before started for a hike closed after its departure', () => {
      const completed = hike({ completedAt: '2026-11-28T15:00:00.000Z' });
      expect(decideHikePartyChange(completed, '2026-11-29T10:00')).toEqual({
        ok: false,
        reason: 'COMPLETED',
      });
    });

    it('ignores the cancelled flag of a hike still open', () => {
      expect(decideHikePartyChange(hike({ cancelled: true }), '2026-11-27T19:00')).toEqual({
        ok: true,
      });
    });
  });
});
