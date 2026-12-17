import type { BookingResult, PartyRequirement } from './bookings.js';

// MH-14: the hiker is told what changed in a booking, so that they can re-plan the trip.

// When the booking takes place, in the hut's local time.
export interface BookingSlotTime {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export interface Change<T> {
  before: T;
  after: T;
}

// Only the parts that changed are present.
export interface BookingUpdateChanges {
  slot?: Change<BookingSlotTime>;
  partySize?: Change<number>;
  tables?: Change<BookingResult['tables']>;
  requirements?: Change<PartyRequirement[]>;
}

// A change of a booking shown to its hiker, until they close it (GET /api/bookings/updates).
export interface BookingUpdate {
  id: number;
  // STAFF: an employee or the warden (MH-13). HIKER: the hiker (MH-06).
  changedBy: 'STAFF' | 'HIKER';
  // When the booking was changed (ISO timestamp).
  createdAt: string;
  // The booking as it is now.
  booking: BookingSlotTime & { id: number };
  changes: BookingUpdateChanges;
}
