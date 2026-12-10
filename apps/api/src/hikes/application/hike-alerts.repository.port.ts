import type { StaffHikeAlert } from '@mountain-hut/shared';
import type { LocalMoment } from '../domain/hike.js';

// An open hike that may be overdue, with the latest OVERDUE hour already recorded for it.
export interface OverdueCandidate {
  hikeId: number;
  returnAt: LocalMoment;
  // null if no OVERDUE alert was recorded yet.
  lastHours: number | null;
}

// MH-24: storage of the alerts about overdue hikes and of the pop-ups closed by the staff. Inside
// UnitOfWork.run every call joins the transaction.
export abstract class HikeAlertsRepository {
  // Open hikes (not completed) expected back between from and to (hut local time, both
  // included) that have not reached the last OVERDUE hour yet.
  abstract findOverdueCandidates(from: LocalMoment, to: LocalMoment): Promise<OverdueCandidate[]>;

  // Hikes completed (not cancelled) from `since` on that were alerted as overdue (an alert that
  // was sent, not skipped) and have no RETURNED alert yet.
  abstract findReturnedCandidates(since: Date): Promise<number[]>;

  // The latest OVERDUE hour recorded for the hike, sent or skipped; null if none.
  abstract findLastOverdueHours(hikeId: number): Promise<number | null>;

  // True if the hike already has a RETURNED alert.
  abstract hasReturnedAlert(hikeId: number): Promise<boolean>;

  // Records an OVERDUE alert for the hour; returns its id.
  abstract createOverdue(
    hikeId: number,
    hoursOverdue: number,
    skipped: boolean,
    at: Date,
  ): Promise<number>;

  // Records the RETURNED alert of the hike; returns its id.
  abstract createReturned(hikeId: number, at: Date): Promise<number>;

  // The pop-ups the staff member has to see: alerts that were sent and that they did not close,
  // the latest first. An OVERDUE alert of a hike completed since then is not shown any more.
  abstract findForStaff(userId: number): Promise<StaffHikeAlert[]>;

  // Closes the pop-up of the alert for the staff member (closing it again changes nothing).
  // False if the alert does not exist or was never sent (skipped).
  abstract dismiss(alertId: number, userId: number, at: Date): Promise<boolean>;
}
