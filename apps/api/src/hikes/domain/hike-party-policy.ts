import type { Hike, LocalMoment } from './hike.js';

export type HikePartyChangeDecision =
  { ok: true } | { ok: false; reason: 'STARTED' | 'COMPLETED' | 'CANCELLED' };

// MH-23 (story clarification): the party can be given and changed until the hike starts. A hike
// starts at its planned departure (issue #53): a departure in the current minute has already come,
// as for MH-20 and MH-22. A completed or cancelled hike (MH-22) is closed: nothing changes on it.
export function decideHikePartyChange(
  hike: Pick<Hike, 'departureAt' | 'completedAt' | 'cancelled'>,
  now: LocalMoment,
): HikePartyChangeDecision {
  if (hike.completedAt !== null) {
    return { ok: false, reason: hike.cancelled ? 'CANCELLED' : 'COMPLETED' };
  }
  if (hike.departureAt <= now) return { ok: false, reason: 'STARTED' };
  return { ok: true };
}
