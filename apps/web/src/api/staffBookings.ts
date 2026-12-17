import type {
  ChangeStaffBookingInput,
  CreateStaffBookingInput,
  HikerProfile,
  StaffBookingResult,
  StaffReservation,
} from '@mountain-hut/shared';
import { apiGet, apiPatch, apiPost } from './client.ts';

// MH-07: hikers matching a name, phone or email.
export function searchHikers(search: string): Promise<HikerProfile[]> {
  const query = new URLSearchParams({ search }).toString();
  return apiGet<HikerProfile[]>(`/hikers?${query}`);
}

// MH-07: a booking entered by the staff for an existing, temporary or new regular hiker.
export function createStaffBooking(input: CreateStaffBookingInput): Promise<StaffBookingResult> {
  return apiPost<StaffBookingResult>('/staff/bookings', input);
}

// MH-13: a reservation as the staff see it before changing it.
export function fetchStaffReservation(id: number): Promise<StaffReservation> {
  return apiGet<StaffReservation>(`/staff/bookings/${id}`);
}

// MH-13: people, tables or dietary requirements of a reservation.
export function changeStaffBooking(id: number, input: ChangeStaffBookingInput): Promise<unknown> {
  return apiPatch<unknown>(`/staff/bookings/${id}`, input);
}
