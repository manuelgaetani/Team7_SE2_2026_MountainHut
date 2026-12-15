import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffReservation } from '@mountain-hut/shared';
import type { BookingsRepository } from './bookings.repository.port.js';
import { GetStaffBooking } from './get-staff-booking.js';

// MH-13: the staff read a reservation before changing it.

const reservation: StaffReservation = {
  id: 42,
  slotId: 3,
  date: '2026-12-10',
  startTime: '12:00',
  endTime: '14:00',
  partySize: 4,
  status: 'CONFIRMED',
  requirements: [{ restrictions: ['VEGAN'], allergies: false, description: '' }],
  tables: [{ tableNumber: 2, assignedSeats: 4 }],
  hiker: { id: 7, fullName: 'Mario Rossi', email: null, phone: '3331234567' },
};

describe('GetStaffBooking', () => {
  const bookings = { findStaffReservation: vi.fn() };
  const useCase = new GetStaffBooking(bookings as unknown as BookingsRepository);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('returns the reservation with its slot, requirements, tables and hiker', async () => {
    bookings.findStaffReservation.mockResolvedValue(reservation);
    await expect(useCase.execute(42)).resolves.toBe(reservation);
    expect(bookings.findStaffReservation).toHaveBeenCalledWith(42);
  });

  it('answers 404 for a booking that does not exist', async () => {
    bookings.findStaffReservation.mockResolvedValue(null);
    await expect(useCase.execute(999)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Booking not found',
    });
  });
});
