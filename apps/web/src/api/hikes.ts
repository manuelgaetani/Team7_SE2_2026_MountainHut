import type {
  HikeEmergency,
  PredefinedHike,
  RegisterHikeInput,
  RegisteredHike,
  StaffHike,
  UpdateHikePartyInput,
} from '@mountain-hut/shared';
import { apiGet, apiPost, apiPut } from './client.ts';

// MH-20: the hut's list of popular hikes, to start the registration from one of them.
export function fetchPredefinedHikes(): Promise<PredefinedHike[]> {
  return apiGet<PredefinedHike[]>('/hikes/predefined');
}

// MH-20: the hikes of the logged-in hiker, the latest departure first.
export function fetchMyHikes(): Promise<RegisteredHike[]> {
  return apiGet<RegisteredHike[]>('/hikes/mine');
}

// MH-20: the hiker comes from the session cookie, never from the body.
export function registerHike(input: RegisterHikeInput): Promise<RegisteredHike> {
  return apiPost<RegisteredHike>('/hikes', input);
}

// MH-20: every registered hike with its hiker, for the hut staff.
export function fetchStaffHikes(): Promise<StaffHike[]> {
  return apiGet<StaffHike[]>('/staff/hikes');
}

// MH-21: the hiker (own hike) or the staff (any hike) confirm the hike has started. A second
// check-in keeps the first time, so the API answers with the hike either way.
export function checkInHike(id: number): Promise<RegisteredHike> {
  return apiPost<RegisteredHike>(`/hikes/${id}/check-in`);
}

// MH-22: the hiker closes one of their hikes. No body: the server decides from the hut time whether
// the hike is completed or, before its departure, cancelled.
export function completeHike(id: number): Promise<RegisteredHike> {
  return apiPost<RegisteredHike>(`/hikes/${id}/complete`);
}

// MH-23 R5: the hiker changes the party of one of their hikes until its departure. The body
// replaces the whole party: a field left out is no longer given ({} removes size and members).
export function updateHikeParty(id: number, input: UpdateHikePartyInput): Promise<RegisteredHike> {
  return apiPut<RegisteredHike>(`/hikes/${id}/party`, input);
}

// MH-25: the route, the party and the hiker of an overdue hike, for the warden only. The API
// refuses with 404 (no such hike), 409 (cancelled or completed) or 422 (not overdue yet).
export function fetchHikeEmergency(id: number): Promise<HikeEmergency> {
  return apiGet<HikeEmergency>(`/staff/hikes/${id}/emergency`);
}
