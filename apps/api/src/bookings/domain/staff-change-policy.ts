import { canAccommodatePartyChange } from './change-seat-allocation.js';
import type { SeatAllocation, TableFreeSeats } from './seat-allocation.js';

export type StaffChangeDecision =
  | { ok: true; tables: SeatAllocation[] }
  | { ok: false; reason: 'SLOT_STARTED' | 'SEATS_MISMATCH' | 'NOT_ENOUGH_SEATS' }
  | { ok: false; reason: 'UNKNOWN_TABLE' | 'TABLE_FULL'; tableNumber: number };

export interface StaffChangeRequest {
  startsAt: Date;
  now: Date;
  // The party size after the change: the new one, or the current one if it does not change.
  partySize: number;
  // Where the party sits now.
  current: SeatAllocation[];
  // Free seats of each table of the slot, the seats of the booking itself counted as free.
  free: TableFreeSeats[];
  // Where the staff place the party by hand; missing when they leave it to the system.
  tables?: SeatAllocation[];
}

const seatsOf = (tables: SeatAllocation[]): number =>
  tables.reduce((sum, t) => sum + t.assignedSeats, 0);

// MH-13: the tables of a reservation changed by the staff.
// The only time limit is the start of the slot, as for the staff reservations of MH-07.
// Tables given by hand must belong to the slot, hold the whole party and have the free seats.
// Otherwise a party whose size does not change stays where it is (e.g. only the requirements
// change); a party that grows or shrinks keeps its tables while it fits there, else it is seated
// again with the MH-01 rules.
export function decideStaffChange(req: StaffChangeRequest): StaffChangeDecision {
  if (req.startsAt.getTime() <= req.now.getTime()) return { ok: false, reason: 'SLOT_STARTED' };

  if (req.tables) {
    if (seatsOf(req.tables) !== req.partySize) return { ok: false, reason: 'SEATS_MISMATCH' };
    for (const asked of req.tables) {
      const table = req.free.find((t) => t.tableNumber === asked.tableNumber);
      if (!table) return { ok: false, reason: 'UNKNOWN_TABLE', tableNumber: asked.tableNumber };
      if (asked.assignedSeats > table.freeSeats) {
        return { ok: false, reason: 'TABLE_FULL', tableNumber: asked.tableNumber };
      }
    }
    const tables = [...req.tables].sort((a, b) => a.tableNumber - b.tableNumber);
    return { ok: true, tables };
  }

  if (req.current.length > 0 && seatsOf(req.current) === req.partySize) {
    return { ok: true, tables: req.current };
  }
  const tables = canAccommodatePartyChange(req.free, req.partySize, req.current);
  return tables ? { ok: true, tables } : { ok: false, reason: 'NOT_ENOUGH_SEATS' };
}
