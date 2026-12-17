import type { BookingSlotTime, BookingUpdateChanges, PartyRequirement } from '@mountain-hut/shared';
import type { SeatAllocation } from './seat-allocation.js';

// MH-14: a booking before and after a change, to tell the hiker what changed.
export interface BookingSnapshot {
  slot: BookingSlotTime;
  partySize: number;
  tables: SeatAllocation[];
  requirements: PartyRequirement[];
}

// Only the parts that changed are present: {} when nothing changed. The format of the API.
export type BookingChanges = BookingUpdateChanges;

const byText = (a: string, b: string): number => a.localeCompare(b);

const slotKey = (s: BookingSlotTime): string => `${s.date} ${s.startTime}-${s.endTime}`;

// The order of the tables and of the requirements is not a change.
const tablesKey = (tables: SeatAllocation[]): string =>
  tables
    .map((t) => `${t.tableNumber}:${t.assignedSeats}`)
    .sort(byText)
    .join(',');

const requirementsKey = (requirements: PartyRequirement[]): string =>
  requirements
    .map((r) => JSON.stringify([[...r.restrictions].sort(byText), r.allergies, r.description]))
    .sort(byText)
    .join(',');

export function bookingChanges(before: BookingSnapshot, after: BookingSnapshot): BookingChanges {
  const changes: BookingChanges = {};
  if (slotKey(before.slot) !== slotKey(after.slot)) {
    changes.slot = { before: before.slot, after: after.slot };
  }
  if (before.partySize !== after.partySize) {
    changes.partySize = { before: before.partySize, after: after.partySize };
  }
  if (tablesKey(before.tables) !== tablesKey(after.tables)) {
    changes.tables = { before: before.tables, after: after.tables };
  }
  if (requirementsKey(before.requirements) !== requirementsKey(after.requirements)) {
    changes.requirements = { before: before.requirements, after: after.requirements };
  }
  return changes;
}

export const hasChanges = (changes: BookingChanges): boolean => Object.keys(changes).length > 0;
