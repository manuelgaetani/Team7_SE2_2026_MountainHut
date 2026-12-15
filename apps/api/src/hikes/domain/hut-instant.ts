import type { LocalMoment } from './hike.js';
import { localMoment } from './hike-registration-policy.js';

const MINUTE_MS = 60_000;

// How far the hut's wall clock is ahead of UTC at the given instant (a whole number of minutes).
function offsetAt(instantMs: number, timeZone: string): number {
  const minute = Math.floor(instantMs / MINUTE_MS) * MINUTE_MS;
  return Date.parse(`${localMoment(new Date(minute), timeZone)}:00.000Z`) - minute;
}

// MH-24: the real instant of a moment of the hut's wall clock, the inverse of localMoment. The
// offset is read twice so a moment near a daylight saving switch gets the offset it has. A moment
// that does not exist (skipped when the clocks go forward) maps to the instant one hour later on
// the wall clock; a moment that happens twice (clocks go back) maps to its second occurrence.
export function instantOf(moment: LocalMoment, timeZone: string): Date {
  const asUtc = Date.parse(`${moment}:00.000Z`);
  const guess = asUtc - offsetAt(asUtc, timeZone);
  return new Date(asUtc - offsetAt(guess, timeZone));
}
