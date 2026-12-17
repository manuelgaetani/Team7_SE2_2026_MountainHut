import type { PartyRequirement } from '@mountain-hut/shared';
import { BookingUpdatesRecorder } from '../src/bookings/application/booking-updates-recorder.js';
import { BookingsService } from '../src/bookings/application/bookings.service.js';
import { ChangeStaffBooking } from '../src/bookings/application/change-staff-booking.js';
import {
  ConfirmationSender,
  TimerSleeper,
} from '../src/bookings/application/confirmation-sender.js';
import { DismissBookingUpdate } from '../src/bookings/application/dismiss-booking-update.js';
import { ListBookingUpdates } from '../src/bookings/application/list-booking-updates.js';
import { PrismaBookingUpdatesRepository } from '../src/bookings/infrastructure/prisma-booking-updates.repository.js';
import { PrismaBookingsRepository } from '../src/bookings/infrastructure/prisma-bookings.repository.js';
import { loadAppConfig } from '../src/config/app-config.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { BookingConfirmationAdapter } from '../src/notifications/infrastructure/booking-confirmation.adapter.js';
import { Mailer } from '../src/notifications/mailer.js';
import { NotificationService } from '../src/notifications/notification.service.js';
import { DomainError } from '../src/shared-kernel/domain-error.js';
import { createBooking, createHiker, createSlot, resetDatabase } from './integration/database.js';

// MH-14: the changes of a booking are stored for its hiker, who reads and closes them.

class FakeMailer extends Mailer {
  async send(): Promise<void> {}
}

// BOOKING_TIMEZONE=Europe/Rome. The slots are on 10 July 2031; "now" is 1 July 2031.
const DAY = '2031-07-10';
const NOW = new Date('2031-07-01T08:00:00Z');
const AFTER_THE_MEAL = new Date('2031-07-11T08:00:00Z');

const vegan: PartyRequirement = { restrictions: ['VEGAN'], allergies: false, description: '' };

describe('Booking updates with PostgreSQL (integration) - MH-14', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const repo = new PrismaBookingsRepository(context);
  const updatesRepo = new PrismaBookingUpdatesRepository(context);
  const recorder = new BookingUpdatesRecorder(updatesRepo);
  const notifier = new BookingConfirmationAdapter(
    context,
    new NotificationService(new FakeMailer(), prisma),
  );
  const sender = new ConfirmationSender(notifier, repo, new TimerSleeper());
  const hikerChange = new BookingsService(uow, repo, sender, config, recorder);
  const staffChange = new ChangeStaffBooking(uow, repo, sender, config, recorder);
  const list = new ListBookingUpdates(repo, updatesRepo, config);
  const dismiss = new DismissBookingUpdate(repo, updatesRepo);

  // The change emails are sent after the commit and not awaited: each test waits for its own.
  const pending: Promise<unknown>[] = [];
  const sendChange = sender.sendChange.bind(sender);
  sender.sendChange = (bookingId, changes) => {
    const sending = sendChange(bookingId, changes);
    pending.push(sending);
    return sending;
  };

  beforeEach(() => resetDatabase(prisma));
  afterEach(() => Promise.allSettled(pending.splice(0)));
  afterAll(() => prisma.$disconnect());

  it('stores a change of the staff, read by the hiker with the booking as it is now', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const slot = await createSlot(prisma, DAY, '19:00', '21:00', [2, 2]);
    const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);

    await staffChange.execute(booking, { partySize: 4 }, NOW);

    expect(await list.execute(anna.userId, NOW)).toEqual([
      {
        id: expect.any(Number),
        changedBy: 'STAFF',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        booking: { id: booking, date: DAY, startTime: '19:00', endTime: '21:00' },
        changes: {
          partySize: { before: 2, after: 4 },
          tables: {
            before: [{ tableNumber: 1, assignedSeats: 2 }],
            after: [
              { tableNumber: 1, assignedSeats: 2 },
              { tableNumber: 2, assignedSeats: 2 },
            ],
          },
        },
      },
    ]);
  });

  it('stores a change of the hiker, with the slot, after the changes before it', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const lunch = await createSlot(prisma, DAY, '12:00', '13:30', [4]);
    const dinner = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
    const booking = await createBooking(prisma, anna.hikerId, lunch, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);

    await staffChange.execute(booking, { requirements: [vegan] }, NOW);
    await hikerChange.change(anna.userId, booking, { slotId: dinner });

    const [latest, first] = await list.execute(anna.userId, NOW);
    expect(latest).toMatchObject({
      changedBy: 'HIKER',
      booking: { id: booking, date: DAY, startTime: '19:00', endTime: '21:00' },
      changes: {
        slot: {
          before: { date: DAY, startTime: '12:00', endTime: '13:30' },
          after: { date: DAY, startTime: '19:00', endTime: '21:00' },
        },
      },
    });
    expect(Object.keys(latest!.changes)).toEqual(['slot']);
    expect(first).toMatchObject({
      changedBy: 'STAFF',
      changes: { requirements: { before: [], after: [vegan] } },
    });
  });

  it('stores nothing when a change leaves the booking as it was', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
    const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);

    await staffChange.execute(booking, { partySize: 2 }, NOW);

    expect(await prisma.bookingUpdate.count()).toBe(0);
  });

  it('closes an update for good, and only for its hiker', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const bruno = await createHiker(prisma, 'bruno@example.test');
    const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
    const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);
    await staffChange.execute(booking, { partySize: 3 }, NOW);
    const [update] = await list.execute(anna.userId, NOW);

    await expect(dismiss.execute(bruno.userId, update!.id, NOW)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await dismiss.execute(anna.userId, update!.id, NOW);

    expect(await list.execute(anna.userId, NOW)).toEqual([]);
    await expect(dismiss.execute(anna.userId, update!.id, NOW)).rejects.toBeInstanceOf(DomainError);
    expect(
      await prisma.bookingUpdate.findUniqueOrThrow({ where: { id: update!.id } }),
    ).toMatchObject({ dismissedAt: NOW });
  });

  it('leaves out the updates of cancelled bookings and of slots already started', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
    const kept = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);
    await staffChange.execute(kept, { partySize: 3 }, NOW);
    const other = await createSlot(prisma, DAY, '12:00', '13:30', [4]);
    const cancelled = await createBooking(prisma, anna.hikerId, other, 'CONFIRMED', [
      { tableNumber: 1, assignedSeats: 2 },
    ]);
    await staffChange.execute(cancelled, { partySize: 3 }, NOW);
    await prisma.booking.update({ where: { id: cancelled }, data: { status: 'CANCELLED' } });

    expect((await list.execute(anna.userId, NOW)).map((u) => u.booking.id)).toEqual([kept]);
    expect(await list.execute(anna.userId, AFTER_THE_MEAL)).toEqual([]);
  });
});
