import { Injectable } from '@nestjs/common';
import type { BookingResult, ChangeStaffBookingInput } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { decideStaffChange } from '../domain/staff-change-policy.js';
import type { StaffChangeDecision } from '../domain/staff-change-policy.js';
import { BookingsRepository } from './bookings.repository.port.js';
import { ConfirmationSender } from './confirmation-sender.js';
import { lockSlots } from './lock-slots.js';

// MH-13: an employee or the warden changes the slot, the party size or the requirements of a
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
      // Booking first, then slots: the same order as the changes of the hikers (MH-06).
      const booking = await this.bookings.lockBooking(bookingId);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.status === 'CANCELLED') {
        throw new DomainError('CONFLICT', 'A cancelled booking cannot be changed');
      }
      if (booking.status === 'REJECTED') {
        throw new DomainError('CONFLICT', 'A rejected booking cannot be changed');
      }

      // The locks make the other bookings on the tables of both slots wait.
      const slotId = input.slotId ?? booking.slotId;
      const movesSlot = slotId !== booking.slotId;
      const starts = await lockSlots(
        this.bookings,
        [booking.slotId, slotId],
        this.config.bookingTimeZone,
      );
      const startsAt = starts.get(booking.slotId);
      if (!startsAt) throw new DomainError('NOT_FOUND', 'Slot not found');
      const newStartsAt = movesSlot ? starts.get(slotId) : undefined;
      if (movesSlot && !newStartsAt) {
        throw new DomainError('NOT_FOUND', 'Target slot not found');
      }

      const partySize = input.partySize ?? booking.partySize;
      const decision = decideStaffChange({
        startsAt,
        newStartsAt,
        now,
        partySize,
        current: await this.bookings.findBookingTables(booking.id),
        free: await this.bookings.findFreeSeatsByTable(slotId, booking.id),
      });
      if (!decision.ok) throw refusal(decision);
      // One active booking per hiker and slot, as when it is entered (MH-01, MH-07).
      if (movesSlot && (await this.bookings.hasActiveBooking(booking.hikerId, slotId))) {
        throw new DomainError('CONFLICT', 'The hiker already has a booking for this slot');
      }

      // The old assignments go first: they point to the booking with its old slot.
      await this.bookings.deleteBookingTables(booking.id);
      const stored = await this.bookings.updateBooking(booking.id, {
        slotId,
        partySize,
      });
      await this.bookings.createBookingTables(booking.id, slotId, decision.tables);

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
    case 'NEW_SLOT_STARTED':
      return new DomainError('UNPROCESSABLE', 'The new slot has already started');
    case 'NOT_ENOUGH_SEATS':
      return new DomainError('CONFLICT', 'Insufficient seats available for the updated booking');
  }
}
