import { hikeMoment, type RegisteredHike } from '@mountain-hut/shared';
import { fromIsoDate, toIsoDate } from './dates.ts';

export type HikeState =
  'PLANNED' | 'UNDER_WAY' | 'NO_CHECK_IN' | 'PAST' | 'COMPLETED' | 'CANCELLED';
export const HIKE_STATE_LABEL: Record<HikeState, string> = {
  PLANNED: 'Planned',
  UNDER_WAY: 'Under way',
  NO_CHECK_IN: 'No check-in',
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

const compact = (minutes: number): string => {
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
  return minutes <= 0 ? 'Due back now' : `Due back in ${compact(minutes)}`;
}

// The hikes listed as past: the expected return has come, or the hiker closed the hike (MH-22).
export const isPast = (state: HikeState): boolean =>
  state === 'PAST' || state === 'COMPLETED' || state === 'CANCELLED';
