import type { Hike, LocalMoment } from './hike.js';

export type HikeCompletionDecision =
  | { ok: true; cancelled: boolean }
  | { ok: false; reason: 'ALREADY_COMPLETED' | 'ALREADY_CANCELLED' };

// MH-22: the hiker marks the hike as safely completed, once. Before the departure the hike has not
// started, so marking it completed cancels it (story clarification). A hike starts at its planned
// departure (issue #53): a departure in the current minute has already come, as for MH-20. After
// the expected return the hike can still be completed: a late hiker confirms the safe arrival.
export function decideHikeCompletion(
  hike: Pick<Hike, 'departureAt' | 'completedAt' | 'cancelled'>,
  now: LocalMoment,
): HikeCompletionDecision {
  if (hike.completedAt !== null) {
    return { ok: false, reason: hike.cancelled ? 'ALREADY_CANCELLED' : 'ALREADY_COMPLETED' };
  }
  return { ok: true, cancelled: hike.departureAt > now };
}
