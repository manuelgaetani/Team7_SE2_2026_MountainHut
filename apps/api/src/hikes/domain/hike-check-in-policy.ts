import type { LocalMoment } from './hike.js';

export type HikeCheckInDecision =
  | { ok: true }
  | { ok: false; reason: 'NOT_STARTED' | 'ALREADY_ENDED' };

// MH-21: a hike can be checked in from its planned departure (its own minute included, as in
// course issue #53) until its expected return, excluded: from then on the hike is past.
export function decideHikeCheckIn(
  departureAt: LocalMoment,
  returnAt: LocalMoment,
  now: LocalMoment,
): HikeCheckInDecision {
  if (now < departureAt) return { ok: false, reason: 'NOT_STARTED' };
  if (now >= returnAt) return { ok: false, reason: 'ALREADY_ENDED' };
  return { ok: true };
}