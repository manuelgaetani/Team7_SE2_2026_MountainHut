import type { StaffHikeAlert } from '@mountain-hut/shared';
import { apiGet, apiPost } from './client.ts';

// MH-24: the alerts about overdue hikers the logged-in staff member has not closed, the latest
// first. The OVERDUE alerts of a hike completed since then are left out by the API.
export function fetchHikeAlerts(): Promise<StaffHikeAlert[]> {
  return apiGet<StaffHikeAlert[]>('/staff/hike-alerts');
}

// MH-24: closes an alert for the logged-in staff member only; the other staff still see it.
export function dismissHikeAlert(id: number): Promise<void> {
  return apiPost<void>(`/staff/hike-alerts/${id}/dismiss`);
}
