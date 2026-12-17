import type { BookingChanges } from '../domain/booking-changes.js';

// Sends the confirmation of a stored booking. The implementation loads what it needs itself, so
// the bookings do not know about recipients, emails or templates.
// SKIPPED: nothing to send (the booking has disappeared or the hiker has no email).
export type ConfirmationStatus = 'SENT' | 'FAILED' | 'SKIPPED';

export abstract class BookingConfirmationNotifier {
  abstract notify(bookingId: number): Promise<ConfirmationStatus>;

  // MH-06: tells the hiker the new details of a changed booking.
  // MH-14: with the changes, also what changed; without them, only the new details.
  abstract notifyChange(bookingId: number, changes?: BookingChanges): Promise<ConfirmationStatus>;
}
