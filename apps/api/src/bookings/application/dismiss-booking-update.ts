import { Injectable } from '@nestjs/common';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { BookingUpdatesRepository } from './booking-updates.repository.port.js';
import { BookingsRepository } from './bookings.repository.port.js';

// MH-14: the hiker closes an update, which is not shown again.
@Injectable()
export class DismissBookingUpdate {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly updates: BookingUpdatesRepository,
  ) {}

  async execute(userId: number, id: number, now: Date): Promise<void> {
    const hikerId = await this.bookings.findHikerIdByUserId(userId);
    // Not found also when the update is already closed or belongs to another hiker: nothing
    // tells a hiker which updates of others exist.
    if (!hikerId || !(await this.updates.dismiss(id, hikerId, now))) {
      throw new DomainError('NOT_FOUND', 'Booking update not found');
    }
  }
}
