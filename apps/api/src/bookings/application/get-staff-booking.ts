import { Injectable } from '@nestjs/common';
import type { StaffReservation } from '@mountain-hut/shared';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { BookingsRepository } from './bookings.repository.port.js';

// MH-13: the staff read a reservation, with its slot, requirements, tables and hiker, before
// changing it. Any status: a cancelled booking is shown too, so the staff see why it cannot change.
@Injectable()
export class GetStaffBooking {
  constructor(private readonly bookings: BookingsRepository) {}

  async execute(bookingId: number): Promise<StaffReservation> {
    const reservation = await this.bookings.findStaffReservation(bookingId);
    if (!reservation) throw new DomainError('NOT_FOUND', 'Booking not found');
    return reservation;
  }
}
