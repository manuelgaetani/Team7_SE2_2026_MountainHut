import { HIKE_OVERDUE_FIRST_HOUR, hikeMoment, type RegisteredHike } from '@mountain-hut/shared';
import { fromIsoDate, toIsoDate } from './dates.ts';

export type HikeState =
  'PLANNED' | 'UNDER_WAY' | 'NO_CHECK_IN' | 'LATE' | 'OVERDUE' | 'PAST' | 'COMPLETED' | 'CANCELLED';
export const HIKE_STATE_LABEL: Record<HikeState, string> = {
  PLANNED: 'Planned',
  UNDER_WAY: 'Under way',
  NO_CHECK_IN: 'No check-in',
  LATE: 'Late',
  OVERDUE: 'Missing',
  PAST: 'Past',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const pad = (n: number): string => String(n).padStart(2, '0');

// The local date and time of a Date as a hike moment, e.g. "2026-11-26T10:00".
export const nowMoment = (now: Date): string =>
  hikeMoment(toIsoDate(now), `${pad(now.getHours())}:${pad(now.getMinutes())}`);

// A hike has started at its departure (issue #53) and is past once the expected return has come.
// MH-21: a started hike is under way only once the hiker or the staff checked in; until then it
// is flagged, so the staff can call the hiker.
// MH-22: a hike the hiker closed is completed (cancelled if closed before its departure), whatever
// the time.
export function hikeState(hike: RegisteredHike, now: string): HikeState {
  if (hike.completedAt !== null) return hike.cancelled ? 'CANCELLED' : 'COMPLETED';
  if (hikeMoment(hike.returnDate, hike.returnTime) <= now) return 'PAST';
  if (hikeMoment(hike.departureDate, hike.departureTime) <= now) {
    return hike.checkedInAt ? 'UNDER_WAY' : 'NO_CHECK_IN';
  }
  return 'PLANNED';
}

// A hike moment (local date and time of the hut) as a Date in the browser's local time.
const localDate = (date: string, time: string): Date => {
  const d = fromIsoDate(date);
  const [hours, minutes] = time.split(':').map(Number);
  d.setHours(hours, minutes, 0, 0);
  return d;
};

export const compactDuration = (minutes: number): string => {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days}d` : `${days}d ${restHours}h`;
};

// MH-21: how long is left until the expected return, so the staff monitor who is due back.
export function returnCountdown(hike: RegisteredHike, now: Date): string {
  const minutes = Math.floor(
    (localDate(hike.returnDate, hike.returnTime).getTime() - now.getTime()) / 60_000,
  );
  return minutes <= 0 ? 'Due back now' : `Due back in ${compactDuration(minutes)}`;
}

// Whole minutes since the expected return; negative before it.
const minutesLate = (hike: RegisteredHike, now: Date): number =>
  Math.floor((now.getTime() - localDate(hike.returnDate, hike.returnTime).getTime()) / 60_000);

// MH-24: for the staff, an open hike is still watched after its expected return: late at first,
// overdue from 2 hours after it, when the API starts alerting the staff. It stays overdue, however
// old, until the hiker marks it done: only then the emergency is over (MH-24 clarification, and
// the PO's answer on MH-25). A closed hike is completed or cancelled as for the hiker (MH-22).
export function staffHikeState(hike: RegisteredHike, now: Date): HikeState {
  const state = hikeState(hike, nowMoment(now));
  if (state !== 'PAST') return state;
  return minutesLate(hike, now) >= HIKE_OVERDUE_FIRST_HOUR * 60 ? 'OVERDUE' : 'LATE';
}

// MH-24: how long the hiker is late, for the late and overdue hikes.
export function lateBy(hike: RegisteredHike, now: Date): string {
  const minutes = minutesLate(hike, now);
  return minutes <= 0 ? 'Due back now' : `${compactDuration(minutes)} late`;
}

// MH-24: the states of an open hike after its expected return, flagged to the staff.
export const isLate = (state: HikeState): boolean => state === 'LATE' || state === 'OVERDUE';

// The hikes listed as past: the expected return has come, or the hiker closed the hike (MH-22).
export const isPast = (state: HikeState): boolean =>
  state === 'PAST' || state === 'COMPLETED' || state === 'CANCELLED';
