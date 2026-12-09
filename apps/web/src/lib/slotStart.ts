import { fromIsoDate } from './dates.ts';

/** When a slot of the hut (date YYYY-MM-DD, start HH:MM) starts, in the time of the browser. */
function slotStart(date: string, startTime: string): Date {
  const start = fromIsoDate(date);
  const [hours, minutes] = startTime.split(':').map(Number);
  start.setHours(hours, minutes);
  return start;
}

// MH-10: the menu of a slot can be written, changed or deleted only before the slot starts.
// The API checks the same rule (422 from the start on); here it only spares the staff a request
// that would be refused.
export function isMenuEditable(date: string, startTime: string, now: Date = new Date()): boolean {
  return now.getTime() < slotStart(date, startTime).getTime();
}

// MH-01: a hiker can book a slot online up to 2 hours before it starts. The API checks the same
// rule (TOO_LATE); here it spares the visitor a link to a meal that cannot be booked (MH-11).
const BOOKING_LEAD_MS = 2 * 60 * 60 * 1000;

export function isBookableOnline(date: string, startTime: string, now: Date = new Date()): boolean {
  return slotStart(date, startTime).getTime() - now.getTime() >= BOOKING_LEAD_MS;
}

// MH-13: a reservation cannot be changed from the start of its slot on.
export function hasSlotStarted(date: string, startTime: string, now: Date = new Date()): boolean {
  return now.getTime() >= slotStart(date, startTime).getTime();
}
