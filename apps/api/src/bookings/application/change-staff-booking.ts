import { Injectable } from '@nestjs/common';
import type { BookingResult, ChangeStaffBookingInput } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { decideStaffChange } from '../domain/staff-change-policy.js';
import type { StaffChangeDecision } from '../domain/staff-change-policy.js';
import { BookingsRepository } from './bookings.repository.port.js';
import { ConfirmationSender } from './confirmation-sender.js';

// MH-13: an employee or the warden changes the party size, the requirements or the tables of a
// reservation, to manage last minute issues. Any reservation, made online or by the staff.
@Injectable()
export class ChangeStaffBooking {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly bookings: BookingsRepository,
    private readonly confirmationSender: ConfirmationSender,
    private readonly config: AppConfig,
  ) {}

  async execute(
    bookingId: number,
    input: ChangeStaffBookingInput,
    now = new Date(),
  ): Promise<BookingResult> {
    const result = await this.uow.run(async () => {
      // Booking first, then slot: the same order as the changes of the hikers (MH-06).
      const booking = await this.bookings.lockBooking(bookingId);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.status === 'CANCELLED') {
        throw new DomainError('CONFLICT', 'A cancelled booking cannot be changed');
      }
      if (booking.status === 'REJECTED') {
        throw new DomainError('CONFLICT', 'A rejected booking cannot be changed');
      }

      // The slot does not change; its lock makes the other bookings on its tables wait.
      const startsAt = await this.bookings.lockSlotAndGetStart(
        booking.slotId,
        this.config.bookingTimeZone,
      );
      if (!startsAt) throw new DomainError('NOT_FOUND', 'Slot not found');

      const partySize = input.partySize ?? booking.partySize;
      const decision = decideStaffChange({
        startsAt,
        now,
        partySize,
        current: await this.bookings.findBookingTables(booking.id),
        free: await this.bookings.findFreeSeatsByTable(booking.slotId, booking.id),
        tables: input.tables,
      });
      if (!decision.ok) throw refusal(decision);

      await this.bookings.deleteBookingTables(booking.id);
      const stored = await this.bookings.updateBooking(booking.id, {
        slotId: booking.slotId,
        partySize,
      });
      await this.bookings.createBookingTables(booking.id, booking.slotId, decision.tables);

      // A list sent by the staff replaces the old one as a whole (MH-05); without it they stay.
      let requirements = input.requirements;
      if (requirements === undefined) {
        requirements = await this.bookings.findRequirements(booking.id);
      } else {
        await this.bookings.replaceRequirements(booking.id, requirements);
      }

      return { ...stored, requirements, tables: decision.tables };
    });

    // After the commit and not awaited, as in MH-06. A hiker without email (a temporary hiker of
    // MH-07) gets nothing: the notification is skipped.
    void this.confirmationSender.sendChange(result.id);
    return result;
  }
}

function refusal(decision: Exclude<StaffChangeDecision, { ok: true }>): DomainError {
  switch (decision.reason) {
    case 'SLOT_STARTED':
      return new DomainError('UNPROCESSABLE', 'The slot has already started');
    case 'SEATS_MISMATCH':
      return new DomainError('UNPROCESSABLE', 'The assigned seats must add up to the party size');
    case 'UNKNOWN_TABLE':
      return new DomainError('UNPROCESSABLE', `Table ${decision.tableNumber} is not in the slot`);
    case 'TABLE_FULL':
      return new DomainError('CONFLICT', `Not enough free seats at table ${decision.tableNumber}`);
    case 'NOT_ENOUGH_SEATS':
      return new DomainError('CONFLICT', 'Insufficient seats available for the updated booking');
  }
}
