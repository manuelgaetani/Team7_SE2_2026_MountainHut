import { canAccommodatePartyChange } from './change-seat-allocation.js';
import type { SeatAllocation, TableFreeSeats } from './seat-allocation.js';

export type StaffChangeDecision =
  | { ok: true; tables: SeatAllocation[] }
  | { ok: false; reason: 'SLOT_STARTED' | 'NOT_ENOUGH_SEATS' };

export interface StaffChangeRequest {
  startsAt: Date;
  now: Date;
  // The party size after the change: the new one, or the current one if it does not change.
  partySize: number;
  // Where the party sits now.
  current: SeatAllocation[];
  // Free seats of each table of the slot, the seats of the booking itself counted as free.
  free: TableFreeSeats[];
}

const seatsOf = (tables: SeatAllocation[]): number =>
  tables.reduce((sum, t) => sum + t.assignedSeats, 0);

// MH-13: the tables of a reservation changed by the staff.
// The only time limit is the start of the slot, as for the staff reservations of MH-07.
// The staff cannot move people to other tables (clarification): a party whose size does not
// change stays where it is (e.g. only the requirements change); when people are added or removed,
// the party is seated again over the whole slot with the usual MH-01 algorithm, as in MH-06.
export function decideStaffChange(req: StaffChangeRequest): StaffChangeDecision {
  if (req.startsAt.getTime() <= req.now.getTime()) return { ok: false, reason: 'SLOT_STARTED' };

  if (req.current.length > 0 && seatsOf(req.current) === req.partySize) {
    return { ok: true, tables: req.current };
  }
  const tables = canAccommodatePartyChange(req.free, req.partySize);
  return tables ? { ok: true, tables } : { ok: false, reason: 'NOT_ENOUGH_SEATS' };
}
