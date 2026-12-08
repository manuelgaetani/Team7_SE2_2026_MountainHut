// MH-24: the hut staff are alerted when a hiker has not marked their hike as completed (MH-22)
// some hours after the expected return.

// The first alert goes out this many hours after the expected return (story notes).
export const HIKE_OVERDUE_FIRST_HOUR = 2;
// One more alert every following hour, up to this hour included (story notes).
export const HIKE_OVERDUE_LAST_HOUR = 6;
// After a stop of the server only the alert of the current hour is sent (course issue #52), and
// only for hikes expected back within this many hours: older ones are not alerted any more.
export const HIKE_OVERDUE_CATCH_UP_HOURS = 24;

// OVERDUE: the hiker is late. RETURNED: a hiker already alerted as late has completed the hike.
export type HikeAlertKind = 'OVERDUE' | 'RETURNED';

// An alert shown as a pop-up to a staff member, until they dismiss it.
export interface StaffHikeAlert {
  id: number;
  kind: HikeAlertKind;
  // OVERDUE: whole hours after the expected return (2 to 6); null for RETURNED.
  hoursOverdue: number | null;
  // When the alert was raised (ISO timestamp).
  createdAt: string;
  hike: {
    id: number;
    destination: string;
    // Expected return, in the hut's local time.
    returnDate: string;
    returnTime: string;
    // When the hiker marked the hike as completed (ISO timestamp), null while it is open.
    completedAt: string | null;
  };
  hiker: {
    fullName: string;
    phone: string | null;
  };
}
