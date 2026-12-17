import { Injectable } from '@nestjs/common';
import type { BookingUpdate } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { BookingUpdatesRepository } from './booking-updates.repository.port.js';
import { BookingsRepository } from './bookings.repository.port.js';

// MH-14: the changes of their bookings that the logged-in hiker has not closed.
@Injectable()
export class ListBookingUpdates {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly updates: BookingUpdatesRepository,
    private readonly config: AppConfig,
  ) {}

  async execute(userId: number, now: Date): Promise<BookingUpdate[]> {
    const hikerId = await this.bookings.findHikerIdByUserId(userId);
    if (!hikerId) {
      throw new DomainError('FORBIDDEN', 'A hiker profile is required to see your booking updates');
    }
    return this.updates.findOpenOfHiker(hikerId, this.config.bookingTimeZone, now);
  }
}
