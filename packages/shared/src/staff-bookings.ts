import { z } from 'zod';
import {
  MAX_REQUIREMENTS_COUNT,
  partyRequirementSchema,
  type BookingResult,
  type MyBookingStatus,
  type PartyRequirement,
} from './bookings.js';
import { MAX_DB_INT } from './primitives.js';

// MH-13: an employee or the warden changes a reservation to manage last minute issues.

// The seats of the party at one table, as the staff place them.
export const tableAssignmentSchema = z.object({
  tableNumber: z.number().int().positive().max(MAX_DB_INT),
  assignedSeats: z.number().int().positive().max(MAX_DB_INT),
});
export type TableAssignment = z.infer<typeof tableAssignmentSchema>;

// Any combination of: the party size (people added or removed), the requirements (the whole new
// list, as in MH-05: `[]` removes them all) and the tables, where the staff place the party by
// hand. The slot cannot be changed here. When the tables are given they must hold the whole
// party: the new party size if it changes, the current one otherwise (checked by the API).
export const changeStaffBookingSchema = z
  .object({
    partySize: z.number().int().positive().max(MAX_DB_INT).optional(),
    requirements: z.array(partyRequirementSchema).max(MAX_REQUIREMENTS_COUNT).optional(),
    tables: z.array(tableAssignmentSchema).min(1).optional(),
  })
  .refine((c) => Object.values(c).some((v) => v !== undefined), {
    message: 'At least one field (partySize, requirements, tables) must be provided',
  })
  .refine(
    (c) => !c.tables || new Set(c.tables.map((t) => t.tableNumber)).size === c.tables.length,
    { message: 'A table can appear only once', path: ['tables'] },
  )
  .refine(
    (c) =>
      !c.tables ||
      c.partySize === undefined ||
      c.tables.reduce((sum, t) => sum + t.assignedSeats, 0) === c.partySize,
    { message: 'The assigned seats must add up to the party size', path: ['tables'] },
  );
export type ChangeStaffBookingInput = z.infer<typeof changeStaffBookingSchema>;

// A reservation as the staff see it before changing it (GET /api/staff/bookings/:id).
export interface StaffReservation {
  id: number;
  slotId: number;
  // Local time of the hut.
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  partySize: number;
  status: MyBookingStatus;
  requirements: PartyRequirement[];
  tables: BookingResult['tables'];
  hiker: { id: number; fullName: string; email: string | null; phone: string | null };
}
