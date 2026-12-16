import {
  HIKE_OVERDUE_CATCH_UP_HOURS,
  HIKE_OVERDUE_FIRST_HOUR,
  HIKE_OVERDUE_LAST_HOUR,
} from '@mountain-hut/shared';

const HOUR_MS = 60 * 60 * 1000;

// The OVERDUE alert to raise now: the hour it is for, and the earlier hours that were never
// raised (the server was down, issue #52) and must be recorded as skipped.
export interface OverdueAlertPlan {
  hoursOverdue: number;
  skippedHours: number[];
}

// MH-24: a hike still open 2 hours after its expected return is overdue; one alert is raised for
// each whole hour from 2 to 6, counted in real hours. lastHours is the latest hour already
// recorded for the hike (null if none). After a stop only the current hour is raised, the missed
// ones are skipped. A hike expected back 24 hours ago or more is not alerted any more, so an
// old hike that was never closed does not send an alert when the check first runs.
export function planOverdueAlert(
  expectedReturn: Date,
  now: Date,
  lastHours: number | null,
): OverdueAlertPlan | null {
  const elapsed = now.getTime() - expectedReturn.getTime();
  if (elapsed < HIKE_OVERDUE_FIRST_HOUR * HOUR_MS) return null;
  if (elapsed >= HIKE_OVERDUE_CATCH_UP_HOURS * HOUR_MS) return null;

  const hoursOverdue = Math.min(HIKE_OVERDUE_LAST_HOUR, Math.floor(elapsed / HOUR_MS));
  const firstMissing = (lastHours ?? HIKE_OVERDUE_FIRST_HOUR - 1) + 1;
  if (hoursOverdue < firstMissing) return null;

  const skippedHours: number[] = [];
  for (let hour = firstMissing; hour < hoursOverdue; hour++) skippedHours.push(hour);
  return { hoursOverdue, skippedHours };
}
