import { Injectable } from '@nestjs/common';
import { bookingChanges, hasChanges } from '../domain/booking-changes.js';
import type { BookingChanges, BookingSnapshot } from '../domain/booking-changes.js';
import { BookingUpdatesRepository } from './booking-updates.repository.port.js';
import type { ChangedBy } from './booking-updates.repository.port.js';

// MH-14: stores what a change did to a booking, for its hiker. Call snapshot after locking the
// booking and before writing, record after writing, in the same unit of work.
@Injectable()
export class BookingUpdatesRecorder {
  constructor(private readonly updates: BookingUpdatesRepository) {}

  snapshot(bookingId: number): Promise<BookingSnapshot> {
    return this.updates.findSnapshot(bookingId);
  }

  // Stores the changes since before, if any. Returns them: {} when nothing changed.
  async record(
    bookingId: number,
    changedBy: ChangedBy,
    before: BookingSnapshot,
  ): Promise<BookingChanges> {
    const changes = bookingChanges(before, await this.updates.findSnapshot(bookingId));
    if (hasChanges(changes)) await this.updates.record(bookingId, changedBy, changes);
    return changes;
  }
}
