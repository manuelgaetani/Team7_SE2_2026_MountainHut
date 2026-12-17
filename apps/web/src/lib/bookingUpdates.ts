import type { BookingResult, BookingSlotTime, BookingUpdate } from '@mountain-hut/shared';
import { dateLong, dateShort, fromIsoDate } from './dates.ts';

// One changed detail of a booking, as text.
export interface ChangedDetail {
  label: string;
  before: string;
  after: string;
}

// The table number when the whole party sits at one table, e.g. "2"; otherwise each table with its
// people, e.g. "1 (3 people), 4 (1 person)". The same words as the emails (MH-13).
function tablesText(tables: BookingResult['tables']): string {
  if (tables.length === 0) return 'none';
  if (tables.length === 1) return String(tables[0].tableNumber);
  return tables
    .map(
      (t) =>
        `${t.tableNumber} (${t.assignedSeats === 1 ? '1 person' : `${t.assignedSeats} people`})`,
    )
    .join(', ');
}

const dayText = (slot: BookingSlotTime): string => dateShort(fromIsoDate(slot.date));
const timeText = (slot: BookingSlotTime): string => `${slot.startTime}–${slot.endTime}`;

// MH-14: what changed in a booking, before and after. The dietary requirements are left out: the
// card shows them as a list. A detail that reads the same is not a change for the hiker, e.g. the
// same table with more people.
export function changedDetails({ changes }: BookingUpdate): ChangedDetail[] {
  const { slot, partySize, tables } = changes;
  const details: ChangedDetail[] = [];
  if (slot) {
    details.push({ label: 'Date', before: dayText(slot.before), after: dayText(slot.after) });
    details.push({ label: 'Time', before: timeText(slot.before), after: timeText(slot.after) });
  }
  if (partySize) {
    details.push({
      label: 'People',
      before: String(partySize.before),
      after: String(partySize.after),
    });
  }
  if (tables) {
    details.push({
      label: tables.before.length > 1 || tables.after.length > 1 ? 'Tables' : 'Table',
      before: tablesText(tables.before),
      after: tablesText(tables.after),
    });
  }
  return details.filter((d) => d.before !== d.after);
}

// The toast about one or more changes made by the hut: one booking is named, several are counted.
export function updatesMessage(updates: BookingUpdate[]): string {
  const bookings = new Map(updates.map((u) => [u.booking.id, u.booking]));
  if (bookings.size > 1) return `${bookings.size} of your bookings have been changed.`;
  return `Your booking of ${dateLong(fromIsoDate(updates[0].booking.date))} has been changed.`;
}
