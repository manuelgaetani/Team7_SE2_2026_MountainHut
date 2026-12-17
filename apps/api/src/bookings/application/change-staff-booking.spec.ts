import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ChangeStaffBookingInput } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { BookingUpdatesRecorder } from './booking-updates-recorder.js';
import { BookingsRepository } from './bookings.repository.port.js';
import { ChangeStaffBooking } from './change-staff-booking.js';
import { ConfirmationSender } from './confirmation-sender.js';

// MH-13: an employee or the warden changes a reservation.

const NOW = new Date('2026-12-10T10:00:00.000Z');
// Starts in 30 minutes: too late for a hiker (MH-06: 48 hours), fine for the staff.
const SOON = new Date('2026-12-10T10:30:00.000Z');

const at = (tableNumber: number, assignedSeats: number) => ({ tableNumber, assignedSeats });
const vegan = { restrictions: [], allergies: false, description: 'vegan' };
const nuts = { restrictions: [], allergies: true, description: '1 nut allergy' };

// A party of 4 at table 2, confirmed, in slot 3.
const locked = { id: 42, hikerId: 7, slotId: 3, partySize: 4, status: 'CONFIRMED' as const };

describe('ChangeStaffBooking', () => {
  let useCase: ChangeStaffBooking;
  const uow = { run: vi.fn() };
  // Called when the unit of work starts and ends, to tell which calls ran inside it.
  const runStarted = vi.fn();
  const runEnded = vi.fn();
  const order = (fn: Mock) => fn.mock.invocationCallOrder[0]!;
  const calledInRun = (fn: Mock) => order(fn) > order(runStarted) && order(fn) < order(runEnded);

  const bookings = {
    lockBooking: vi.fn(),
    lockSlotAndGetStart: vi.fn(),
    findBookingTables: vi.fn(),
    findFreeSeatsByTable: vi.fn(),
    deleteBookingTables: vi.fn(),
    updateBooking: vi.fn(),
    createBookingTables: vi.fn(),
    findRequirements: vi.fn(),
    replaceRequirements: vi.fn(),
  };
  const confirmationSender = { sendChange: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome' };

  const change = (input: ChangeStaffBookingInput, id = 42) => useCase.execute(id, input, NOW);

  beforeEach(async () => {
    vi.resetAllMocks();
    uow.run.mockImplementation(async (work: () => Promise<unknown>) => {
      runStarted();
      try {
        return await work();
      } finally {
        runEnded();
      }
    });
    bookings.lockBooking.mockResolvedValue(locked);
    bookings.lockSlotAndGetStart.mockResolvedValue(SOON);
    bookings.findBookingTables.mockResolvedValue([at(2, 4)]);
    // The seats of the booking itself count as free.
    bookings.findFreeSeatsByTable.mockResolvedValue([
      { tableNumber: 1, freeSeats: 2 },
      { tableNumber: 2, freeSeats: 4 },
      { tableNumber: 3, freeSeats: 6 },
    ]);
    bookings.updateBooking.mockImplementation((id: number, c: { partySize: number }) =>
      Promise.resolve({ id, slotId: 3, partySize: c.partySize, status: 'CONFIRMED' }),
    );
    bookings.findRequirements.mockResolvedValue([vegan]);
    confirmationSender.sendChange.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        ChangeStaffBooking,
        { provide: UnitOfWork, useValue: uow },
        { provide: BookingsRepository, useValue: bookings },
        { provide: ConfirmationSender, useValue: confirmationSender },
        { provide: AppConfig, useValue: config },
      ],
    }).compile();
    useCase = module.get(ChangeStaffBooking);
  });

  // ---------------------------------------------------------------------------------------
  // Black box: what the story asks, seen from outside.
  // ---------------------------------------------------------------------------------------
  describe('black-box', () => {
    describe('add or remove people: the usual MH-01 algorithm (R2, R3)', () => {
      it('seats a larger party again with the MH-01 algorithm', async () => {
        const result = await change({ partySize: 6 });
        expect(result).toEqual({
          id: 42,
          slotId: 3,
          partySize: 6,
          status: 'CONFIRMED',
          requirements: [vegan],
          tables: [at(3, 6)],
        });
        expect(bookings.updateBooking).toHaveBeenCalledWith(42, { slotId: 3, partySize: 6 });
        expect(bookings.createBookingTables).toHaveBeenCalledWith(42, 3, [at(3, 6)]);
      });

      it('moves a smaller party to the smallest table that fits it', async () => {
        const result = await change({ partySize: 2 });
        expect(result).toMatchObject({ partySize: 2, tables: [at(1, 2)] });
      });

      it('leaves the party where it is when the same party size is sent', async () => {
        const result = await change({ partySize: 4 });
        expect(result.tables).toEqual([at(2, 4)]);
      });

      it('answers 409 when the free seats are not enough', async () => {
        await expect(change({ partySize: 13 })).rejects.toMatchObject({
          code: 'CONFLICT',
          message: 'Insufficient seats available for the updated booking',
        });
        expect(bookings.updateBooking).not.toHaveBeenCalled();
      });
    });

    describe('change or add dietary restrictions and allergies (R4)', () => {
      it('replaces the whole list and leaves the party where it is', async () => {
        const result = await change({ requirements: [vegan, nuts] });
        expect(bookings.replaceRequirements).toHaveBeenCalledWith(42, [vegan, nuts]);
        expect(result).toMatchObject({ requirements: [vegan, nuts], tables: [at(2, 4)] });
      });

      it('removes them all with an empty list', async () => {
        const result = await change({ requirements: [] });
        expect(bookings.replaceRequirements).toHaveBeenCalledWith(42, []);
        expect(result.requirements).toEqual([]);
      });

      it('keeps the stored list when no list is sent', async () => {
        const result = await change({ partySize: 2 });
        expect(bookings.replaceRequirements).not.toHaveBeenCalled();
        expect(result.requirements).toEqual([vegan]);
      });
    });

    describe('which reservations can change (R1, R5)', () => {
      it('answers 404 for a booking that does not exist', async () => {
        bookings.lockBooking.mockResolvedValue(null);
        await expect(change({ partySize: 2 }, 999)).rejects.toMatchObject({
          code: 'NOT_FOUND',
          message: 'Booking not found',
        });
      });

      it('changes the booking of any hiker, pending ones included', async () => {
        bookings.lockBooking.mockResolvedValue({ ...locked, hikerId: 99, status: 'PENDING' });
        bookings.updateBooking.mockResolvedValue({ ...locked, status: 'PENDING' });
        const result = await change({ requirements: [nuts] });
        expect(result.status).toBe('PENDING');
      });

      it.each([
        ['CANCELLED', 'A cancelled booking cannot be changed'],
        ['REJECTED', 'A rejected booking cannot be changed'],
      ])('answers 409 for a %s booking', async (status, message) => {
        bookings.lockBooking.mockResolvedValue({ ...locked, status });
        await expect(change({ partySize: 2 })).rejects.toMatchObject({
          code: 'CONFLICT',
          message,
        });
        expect(bookings.lockSlotAndGetStart).not.toHaveBeenCalled();
      });
    });

    describe('time limit: the start of the slot (R6)', () => {
      it('changes a reservation 30 minutes before the slot', async () => {
        await expect(change({ partySize: 3 })).resolves.toMatchObject({ partySize: 3 });
      });

      it.each([
        ['exactly at the start', NOW],
        ['after the start', new Date(NOW.getTime() - 1)],
      ])('answers 422 %s', async (_case, startsAt) => {
        bookings.lockSlotAndGetStart.mockResolvedValue(startsAt);
        await expect(change({ partySize: 3 })).rejects.toMatchObject({
          code: 'UNPROCESSABLE',
          message: 'The slot has already started',
        });
      });
    });

    describe('email to the hiker (R7)', () => {
      it('sends the change email after the change', async () => {
        await change({ partySize: 3 });
        expect(confirmationSender.sendChange).toHaveBeenCalledWith(42);
      });

      it('does not wait for the email', async () => {
        confirmationSender.sendChange.mockReturnValue(new Promise(() => {}));
        await expect(change({ partySize: 3 })).resolves.toMatchObject({ id: 42 });
      });

      it('sends nothing when the change is refused', async () => {
        await expect(change({ partySize: 13 })).rejects.toBeInstanceOf(DomainError);
        expect(confirmationSender.sendChange).not.toHaveBeenCalled();
      });
    });
  });

  // ---------------------------------------------------------------------------------------
  // White box: how the change is stored.
  // ---------------------------------------------------------------------------------------
  describe('white-box', () => {
    it('reads and writes everything inside one unit of work', async () => {
      await change({ partySize: 5, requirements: [nuts] });
      expect(uow.run).toHaveBeenCalledOnce();
      for (const fn of [
        bookings.lockBooking,
        bookings.lockSlotAndGetStart,
        bookings.findBookingTables,
        bookings.findFreeSeatsByTable,
        bookings.deleteBookingTables,
        bookings.updateBooking,
        bookings.createBookingTables,
        bookings.replaceRequirements,
      ]) {
        expect(calledInRun(fn)).toBe(true);
      }
    });

    it('locks the booking before its slot, in the time zone of the hut', async () => {
      await change({ partySize: 3 });
      expect(bookings.lockBooking).toHaveBeenCalledWith(42);
      expect(bookings.lockSlotAndGetStart).toHaveBeenCalledWith(3, 'Europe/Rome');
      expect(order(bookings.lockBooking)).toBeLessThan(order(bookings.lockSlotAndGetStart));
    });

    it('counts the seats of the booking itself as free', async () => {
      await change({ partySize: 3 });
      expect(bookings.findFreeSeatsByTable).toHaveBeenCalledWith(3, 42);
      expect(bookings.findBookingTables).toHaveBeenCalledWith(42);
    });

    it('replaces the old tables after the seats are checked', async () => {
      await change({ partySize: 3 });
      expect(order(bookings.findFreeSeatsByTable)).toBeLessThan(
        order(bookings.deleteBookingTables),
      );
      expect(order(bookings.deleteBookingTables)).toBeLessThan(order(bookings.createBookingTables));
    });

    it('keeps the slot of the booking', async () => {
      await change({ partySize: 6 });
      expect(bookings.updateBooking).toHaveBeenCalledWith(42, { slotId: 3, partySize: 6 });
    });

    it('answers 404 when the slot has gone', async () => {
      bookings.lockSlotAndGetStart.mockResolvedValue(null);
      await expect(change({ partySize: 3 })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Slot not found',
      });
    });

    it('writes nothing when the change is refused', async () => {
      await expect(change({ partySize: 13 })).rejects.toBeInstanceOf(DomainError);
      expect(bookings.deleteBookingTables).not.toHaveBeenCalled();
      expect(bookings.updateBooking).not.toHaveBeenCalled();
      expect(bookings.createBookingTables).not.toHaveBeenCalled();
      expect(bookings.replaceRequirements).not.toHaveBeenCalled();
    });

    it('sends the email after the unit of work', async () => {
      await change({ partySize: 3 });
      expect(order(confirmationSender.sendChange)).toBeGreaterThan(order(runEnded));
    });

    it('uses the current time when none is given', async () => {
      vi.useFakeTimers({ now: NOW });
      try {
        bookings.lockSlotAndGetStart.mockResolvedValue(NOW);
        await expect(useCase.execute(42, { partySize: 3 })).rejects.toMatchObject({
          message: 'The slot has already started',
        });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // MH-14: the change is stored for the hiker, read before the writes and after them.
  it('stores the change for the hiker inside the unit of work (MH-14)', async () => {
    const before = { partySize: 4 };
    const recorder = { snapshot: vi.fn().mockResolvedValue(before), record: vi.fn() };
    const withUpdates = new ChangeStaffBooking(
      uow as unknown as UnitOfWork,
      bookings as unknown as BookingsRepository,
      confirmationSender as unknown as ConfirmationSender,
      config as AppConfig,
      recorder as unknown as BookingUpdatesRecorder,
    );

    await withUpdates.execute(42, { partySize: 3 }, NOW);

    expect(recorder.snapshot).toHaveBeenCalledWith(42);
    expect(order(recorder.snapshot)).toBeLessThan(order(bookings.deleteBookingTables));
    expect(recorder.record).toHaveBeenCalledWith(42, 'STAFF', before);
    expect(calledInRun(recorder.record)).toBe(true);
  });
});
