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

// The slot (date and time), the party size (people added or removed) and the requirements (the
// whole new list, as in MH-05: `[]` removes them all), at least one of them. The staff cannot place
// people at tables by hand (clarification): when the slot or the party size changes, the API seats
// the party again with the MH-01 algorithm. Other fields, such as tables, are dropped.
export const changeStaffBookingSchema = z
  .object({
    slotId: z.number().int().positive().max(MAX_DB_INT).optional(),
    partySize: z.number().int().positive().max(MAX_DB_INT).optional(),
    requirements: z.array(partyRequirementSchema).max(MAX_REQUIREMENTS_COUNT).optional(),
  })
  .refine((c) => Object.values(c).some((v) => v !== undefined), {
    message: 'At least one field (slotId, partySize, requirements) must be provided',
  });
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
