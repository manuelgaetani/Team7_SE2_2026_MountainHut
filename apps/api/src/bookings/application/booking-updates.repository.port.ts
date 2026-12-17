import type { BookingUpdate } from '@mountain-hut/shared';
import type { BookingChanges, BookingSnapshot } from '../domain/booking-changes.js';

// MH-14: STAFF is an employee or the warden (MH-13), HIKER the hiker of the booking (MH-06).
export type ChangedBy = BookingUpdate['changedBy'];

export abstract class BookingUpdatesRepository {
  // The slot, the party, the tables and the requirements of a booking as they are now.
  abstract findSnapshot(bookingId: number): Promise<BookingSnapshot>;

  abstract record(bookingId: number, changedBy: ChangedBy, changes: BookingChanges): Promise<void>;

  // The updates the hiker has not closed, of their CONFIRMED or PENDING bookings whose slot has
  // not started, the latest first.
  abstract findOpenOfHiker(hikerId: number, timeZone: string, now: Date): Promise<BookingUpdate[]>;

  // Closes an open update of the hiker. false if there is none with that id.
  abstract dismiss(id: number, hikerId: number, now: Date): Promise<boolean>;
}
