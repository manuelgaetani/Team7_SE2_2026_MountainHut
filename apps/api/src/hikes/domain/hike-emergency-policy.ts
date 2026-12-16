import { HIKE_OVERDUE_FIRST_HOUR } from '@mountain-hut/shared';
import type { Hike } from './hike.js';

const HOUR_MS = 60 * 60 * 1000;

// Why the emergency details of a hike are not shown.
export type EmergencyRefusal = 'CANCELLED' | 'COMPLETED' | 'NOT_OVERDUE';

export type EmergencyAccess = { ok: true } | { ok: false; reason: EmergencyRefusal };

// MH-25: the warden sees the emergency details of a hike only while it is overdue, as in MH-24:
// still open 2 hours after its expected return, counted in real hours. There is no upper limit:
// the hike stays an emergency until the hiker marks it done (PO's answer), then it is not one any
// more. A cancelled hike never started.
export function decideEmergencyAccess(
  hike: Pick<Hike, 'completedAt' | 'cancelled'>,
  expectedReturn: Date,
  now: Date,
): EmergencyAccess {
  if (hike.cancelled) return { ok: false, reason: 'CANCELLED' };
  if (hike.completedAt !== null) return { ok: false, reason: 'COMPLETED' };
  if (now.getTime() - expectedReturn.getTime() < HIKE_OVERDUE_FIRST_HOUR * HOUR_MS) {
    return { ok: false, reason: 'NOT_OVERDUE' };
  }
  return { ok: true };
}
