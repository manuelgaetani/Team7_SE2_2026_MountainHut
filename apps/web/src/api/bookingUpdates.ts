import type { BookingUpdate } from '@mountain-hut/shared';
import { apiGet, apiPost } from './client.ts';

// MH-14: the changes of the logged-in hiker's bookings they have not closed, the latest first.
export function fetchBookingUpdates(): Promise<BookingUpdate[]> {
  return apiGet<BookingUpdate[]>('/bookings/updates');
}

// MH-14: closes an update, which is not shown again.
export function dismissBookingUpdate(id: number): Promise<void> {
  return apiPost<void>(`/bookings/updates/${id}/dismiss`);
}
