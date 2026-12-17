import type { RegisteredHike, SlotDetails } from '@mountain-hut/shared';
import { fromIsoDate, toIsoDate } from './dates.ts';
import { hikeState, nowMoment } from './hikeState.ts';
import type { Meal } from './meals.ts';
import { isMenuEditable } from './slotStart.ts';

// MH-24: an open hike is late from 2 real hours after its expected return.
export const OVERDUE_AFTER_MS = 2 * 60 * 60 * 1000;

export interface HikeGlance {
  // Started and not back yet: under way, started without a check-in, or past the expected return
  // while the hiker has not confirmed the safe arrival (MH-22). Only the hikes of today: those
  // expected back before today are left to the hikes page.
  out: number;
  // Not cancelled hikes leaving today, whatever their state now.
  scheduledToday: number;
  // Open hikes 2 hours or more past their expected return, whatever day they were expected back:
  // a hiker stays overdue until the hike is closed (MH-24).
  overdue: number;
}

// The expected return of a hike (hut local time) as a Date in the browser's local time.
const returnDate = (hike: RegisteredHike): Date => {
  const d = fromIsoDate(hike.returnDate);
  const [hours, minutes] = hike.returnTime.split(':').map(Number);
  d.setHours(hours, minutes, 0, 0);
  return d;
};

export function isOverdue(hike: RegisteredHike, now: Date): boolean {
  return (
    hike.completedAt === null && now.getTime() - returnDate(hike).getTime() >= OVERDUE_AFTER_MS
  );
}

// The hike figures of the staff home page.
export function hikeGlance(hikes: RegisteredHike[], now: Date): HikeGlance {
  const moment = nowMoment(now);
  const today = toIsoDate(now);
  let out = 0;
  let scheduledToday = 0;
  let overdue = 0;
  for (const hike of hikes) {
    const state = hikeState(hike, moment);
    const started = state === 'UNDER_WAY' || state === 'NO_CHECK_IN' || state === 'PAST';
    if (started && hike.returnDate >= today) out += 1;
    if (hike.departureDate === today && !hike.cancelled) scheduledToday += 1;
    if (isOverdue(hike, now)) overdue += 1;
  }
  return { out, scheduledToday, overdue };
}

const pad = (n: number): string => String(n).padStart(2, '0');

// The slot under way, otherwise the first one still to start; null when the service is over.
// `slots` are the slots of today, ordered by start time.
export function nextSlot(slots: SlotDetails[], now: Date): SlotDetails | null {
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return slots.find((slot) => slot.endTime > time) ?? null;
}

// The meals of today still to start whose menu is not written yet: the staff can still write it.
export function mealsWithoutMenu(meals: Meal[], now: Date): Meal[] {
  return meals.filter(
    (meal) => meal.menu === null && isMenuEditable(meal.date, meal.startTime, now),
  );
}
