import { vi } from 'vitest';
import type { PartyRequirement } from '@mountain-hut/shared';
import { ChangeStaffBooking } from '../src/bookings/application/change-staff-booking.js';
import {
  ConfirmationSender,
  TimerSleeper,
} from '../src/bookings/application/confirmation-sender.js';
import { GetStaffBooking } from '../src/bookings/application/get-staff-booking.js';
import { PrismaBookingsRepository } from '../src/bookings/infrastructure/prisma-bookings.repository.js';
import { loadAppConfig } from '../src/config/app-config.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { BookingConfirmationAdapter } from '../src/notifications/infrastructure/booking-confirmation.adapter.js';
import { Mailer } from '../src/notifications/mailer.js';
import type { MailMessage } from '../src/notifications/mailer.js';
import { NotificationService } from '../src/notifications/notification.service.js';
import { createBooking, createHiker, createSlot, resetDatabase } from './integration/database.js';

// Keeps the emails instead of sending them.
class FakeMailer extends Mailer {
  sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

// The integration tests run with BOOKING_TIMEZONE=Europe/Rome (UTC+2 in July). The slots are on
// 10 July 2031 at 19:00 in Rome (17:00 UTC); "now" is 1 July 2031 at 10:00 in Rome.
const DAY = '2031-07-10';
const NOW = new Date('2031-07-01T08:00:00Z');
const SLOT_START = new Date('2031-07-10T17:00:00Z');

const vegan: PartyRequirement = { restrictions: ['VEGAN'], allergies: false, description: '' };
const noNuts: PartyRequirement = {
  restrictions: ['NUT_FREE'],
  allergies: true,
  description: 'peanuts',
};

describe('Staff change a reservation with PostgreSQL (integration) - MH-13', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const repo = new PrismaBookingsRepository(context);
  const mailer = new FakeMailer();
  const notifier = new BookingConfirmationAdapter(context, new NotificationService(mailer, prisma));
  const sender = new ConfirmationSender(notifier, repo, new TimerSleeper());
  const change = new ChangeStaffBooking(
    new PrismaUnitOfWork(prisma, context),
    repo,
    sender,
    config,
  );
  const read = new GetStaffBooking(repo);

  // The change email is sent after the commit and not awaited: each test waits for its own
  // before the next one empties the database.
  const pending: Promise<unknown>[] = [];
  const sendChange = sender.sendChange.bind(sender);
  sender.sendChange = (bookingId) => {
    const sending = sendChange(bookingId);
    pending.push(sending);
    return sending;
  };
  const emailsSettled = () => Promise.allSettled(pending.splice(0));

  // Table assignments of a booking, as "table:seats".
  const tablesOf = async (bookingId: number): Promise<string[]> =>
    (
      await prisma.bookingTable.findMany({ where: { bookingId }, orderBy: { tableNumber: 'asc' } })
    ).map((t) => `${t.tableNumber}:${t.assignedSeats}`);
  // The requirements of a booking, in the order they were entered.
  const needsOf = (bookingId: number) =>
    prisma.partyRequirement.findMany({
      where: { bookingId },
      orderBy: { id: 'asc' },
      select: { restrictions: true, allergies: true, description: true },
    });
  // Seats taken at one table of a slot, by every booking.
  const seatsAt = async (slotId: number, tableNumber: number): Promise<number> =>
    (
      await prisma.bookingTable.aggregate({
        where: { slotId, tableNumber },
        _sum: { assignedSeats: true },
      })
    )._sum.assignedSeats ?? 0;
  // The state a refused change must not touch.
  const snapshot = async (bookingId: number) => ({
    booking: await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } }),
    tables: await tablesOf(bookingId),
    requirements: await needsOf(bookingId),
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    mailer.sent = [];
  });

  afterEach(async () => {
    await emailsSettled();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('people added or removed: the usual MH-01 algorithm (R2, R3)', () => {
    it('seats a larger party again even when it still fits at its table', async () => {
      // No moving by hand (clarification): the 5 people go to table 1, the smallest that fits.
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [6, 8]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 3 },
      ]);

      const result = await change.execute(booking, { partySize: 5 }, NOW);

      expect(result.tables).toEqual([{ tableNumber: 1, assignedSeats: 5 }]);
      expect(await tablesOf(booking)).toEqual(['1:5']);
      expect(await seatsAt(slot, 2)).toBe(0);
    });

    it('uses the room left by a cancellation when people are added', async () => {
      // Tables of 2, 4 and 6 seats. Anna's 2 at table 3 leave Bruno's 6 no table of their own.
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [2, 4, 6]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 3, assignedSeats: 2 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 4 },
      ]);
      // Cancelled as MH-08 does: the tables stay as history and their seats are free.
      await prisma.booking.update({ where: { id: a }, data: { status: 'CANCELLED' } });

      await change.execute(b, { partySize: 6 }, NOW);

      expect(await tablesOf(b)).toEqual(['3:6']);
      expect(await seatsAt(slot, 2)).toBe(0);
    });

    it('brings a split party together at one table when one is enough', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4, 8]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
        { tableNumber: 2, assignedSeats: 2 },
      ]);

      await change.execute(booking, { partySize: 5 }, NOW);

      expect(await tablesOf(booking)).toEqual(['3:5']);
    });

    it('refuses more people than the free seats (409), changing nothing', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      await createBooking(prisma, bruno.hikerId, slot, 'PENDING', [
        { tableNumber: 2, assignedSeats: 4 },
      ]);
      const before = await snapshot(a);

      await expect(change.execute(a, { partySize: 5 }, NOW)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'Insufficient seats available for the updated booking',
      });

      expect(await snapshot(a)).toEqual(before);
    });

    it('frees the seats left by a smaller party for the other parties', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [6]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 5 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 1 },
      ]);

      await change.execute(a, { partySize: 2 }, NOW);
      await change.execute(b, { partySize: 4 }, NOW);

      expect(await tablesOf(a)).toEqual(['1:2']);
      expect(await tablesOf(b)).toEqual(['1:4']);
    });
  });

  describe('another slot (clarification: the time slot can change)', () => {
    it('moves the party, freeing its old seats, and emails the new date and tables', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const from = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const to = await createSlot(prisma, '2031-07-12', '12:00', '14:00', [8, 4]);
      const booking = await createBooking(prisma, anna.hikerId, from, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 3 },
      ]);
      await prisma.partyRequirement.create({ data: { bookingId: booking, ...vegan } });

      const result = await change.execute(booking, { slotId: to }, NOW);
      await emailsSettled();

      expect(result).toMatchObject({
        slotId: to,
        partySize: 3,
        requirements: [vegan],
        tables: [{ tableNumber: 2, assignedSeats: 3 }],
      });
      expect(await read.execute(booking)).toMatchObject({ slotId: to, date: '2031-07-12' });
      expect(await seatsAt(from, 1)).toBe(0);
      expect(await seatsAt(to, 2)).toBe(3);
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0].text).toContain('12:00');
      expect(mailer.sent[0].text).toContain('Table: 2');
    });

    it.each([
      ['is full', 'CONFLICT', 'Insufficient seats available for the updated booking'],
      ['has another booking of the hiker', 'CONFLICT', 'The hiker already has a booking'],
      ['does not exist', 'NOT_FOUND', 'Target slot not found'],
      ['has started', 'UNPROCESSABLE', 'The new slot has already started'],
    ])('changes nothing when the new slot %s', async (why, code, message) => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const from = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const day = why === 'has started' ? '2031-06-30' : '2031-07-12';
      const to = await createSlot(prisma, day, '12:00', '14:00', [4]);
      const booking = await createBooking(prisma, anna.hikerId, from, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      if (why === 'is full' || why === 'has another booking of the hiker') {
        const [hikerId, assignedSeats] = why === 'is full' ? [bruno.hikerId, 4] : [anna.hikerId, 1];
        await createBooking(prisma, hikerId, to, 'CONFIRMED', [{ tableNumber: 1, assignedSeats }]);
      }
      const before = await snapshot(booking);
      const target = why === 'does not exist' ? to + 1000 : to;

      await expect(change.execute(booking, { slotId: target }, NOW)).rejects.toMatchObject({
        code,
        message: expect.stringContaining(message),
      });

      expect(await snapshot(booking)).toEqual(before);
    });

    it('lets two parties swap their slots at the same time without a deadlock', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const first = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const second = await createSlot(prisma, '2031-07-12', '19:00', '21:00', [4]);
      const a = await createBooking(prisma, anna.hikerId, first, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, second, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);

      await Promise.all([
        change.execute(a, { slotId: second }, NOW),
        change.execute(b, { slotId: first }, NOW),
      ]);

      expect(await seatsAt(first, 1)).toBe(2);
      expect(await seatsAt(second, 1)).toBe(2);
      expect((await read.execute(a)).slotId).toBe(second);
      expect((await read.execute(b)).slotId).toBe(first);
    });
  });

  describe('requirements (R4)', () => {
    it('replaces the list of one booking only, keeping its tables, and removes it with []', async () => {
      // A hiker's change (MH-06) would seat the party again at table 1.
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 6]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 3 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      await prisma.partyRequirement.create({ data: { bookingId: a, ...vegan } });
      await prisma.partyRequirement.create({ data: { bookingId: b, ...vegan } });

      await change.execute(a, { requirements: [noNuts, vegan] }, NOW);
      expect(await needsOf(a)).toEqual([noNuts, vegan]);
      expect(await tablesOf(a)).toEqual(['2:3']);

      await change.execute(a, { requirements: [] }, NOW);
      expect(await needsOf(a)).toEqual([]);
      expect(await needsOf(b)).toEqual([vegan]);
    });
  });

  describe('which reservations (R5, R6)', () => {
    it('refuses to change a cancelled booking (409), changing nothing', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      // Cancelled as MH-08 does: the tables stay as history.
      await prisma.booking.update({ where: { id: booking }, data: { status: 'CANCELLED' } });
      const before = await snapshot(booking);

      await expect(change.execute(booking, { partySize: 3 }, NOW)).rejects.toMatchObject({
        code: 'CONFLICT',
      });

      expect(await snapshot(booking)).toEqual(before);
    });

    it('refuses a change at the start of the slot, 19:00 in the hut (422)', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      const before = await snapshot(booking);

      await expect(change.execute(booking, { partySize: 3 }, SLOT_START)).rejects.toMatchObject({
        code: 'UNPROCESSABLE',
        message: 'The slot has already started',
      });

      expect(await snapshot(booking)).toEqual(before);
    });
  });

  describe('nothing half done, changes at the same time (R7)', () => {
    it('lets only one of two larger parties take the last seats, without overbooking', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const carla = await createHiker(prisma, 'carla@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      await createBooking(prisma, carla.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 2 },
      ]);
      // 2 seats are free: each party grows by 2, so only one of them can have them.

      const results = await Promise.allSettled([
        change.execute(a, { partySize: 4 }, NOW),
        change.execute(b, { partySize: 4 }, NOW),
      ]);

      const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect(refused[0].reason).toMatchObject({ code: 'CONFLICT' });
      expect(await seatsAt(slot, 1)).toBe(4);
      expect(await seatsAt(slot, 2)).toBe(4);
    });

    it('rolls back the whole change when writing the new tables fails', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      await prisma.partyRequirement.create({ data: { bookingId: booking, ...vegan } });
      const before = await snapshot(booking);
      vi.spyOn(repo, 'createBookingTables').mockRejectedValueOnce(new Error('database down'));

      await expect(
        change.execute(booking, { partySize: 3, requirements: [] }, NOW),
      ).rejects.toThrow('database down');

      // The old tables, deleted before the failure, are back with the old party size.
      expect(await snapshot(booking)).toEqual(before);
      expect(mailer.sent).toEqual([]);
    });
  });

  describe('change email (R8)', () => {
    it('emails the hiker the new tables, recorded as a change', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      // Two tables of 2: the party of 4 is split by the MH-01 algorithm.
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [2, 2]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);

      await change.execute(booking, { partySize: 4 }, NOW);
      await emailsSettled();

      expect(mailer.sent).toHaveLength(1);
      const [email] = mailer.sent;
      expect(email.to).toBe('anna@example.test');
      expect(email.subject).toMatch(new RegExp(`^Booking n. ${booking} changed - `));
      expect(email.text).toContain('Tables: 1 (2 people), 2 (2 people)');
      expect(
        await prisma.notification.findMany({
          where: { bookingId: booking },
          select: { type: true, status: true },
        }),
      ).toEqual([{ type: 'BOOKING_CHANGE', status: 'SENT' }]);
    });

    it('changes the reservation of a temporary hiker without sending anything', async () => {
      // A hiker entered by the staff (MH-07): no account, so no email.
      const walkIn = await prisma.hiker.create({ data: { fullName: 'Walk-in Verdi' } });
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4]);
      const booking = await createBooking(prisma, walkIn.id, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);

      await change.execute(booking, { partySize: 4 }, NOW);
      await emailsSettled();

      expect(await tablesOf(booking)).toEqual(['1:4']);
      expect(mailer.sent).toEqual([]);
      expect(await prisma.notification.count()).toBe(0);
    });
  });

  describe('reading a reservation (R9)', () => {
    it('returns the slot in hut time, the party, the requirements, the tables and the hiker', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'PENDING', [
        { tableNumber: 2, assignedSeats: 1 },
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      await prisma.partyRequirement.create({ data: { bookingId: booking, ...vegan } });
      await prisma.partyRequirement.create({ data: { bookingId: booking, ...noNuts } });

      expect(await read.execute(booking)).toEqual({
        id: booking,
        slotId: slot,
        date: DAY,
        startTime: '19:00',
        endTime: '21:00',
        partySize: 3,
        status: 'PENDING',
        requirements: [vegan, noNuts],
        tables: [
          { tableNumber: 1, assignedSeats: 2 },
          { tableNumber: 2, assignedSeats: 1 },
        ],
        hiker: {
          id: anna.hikerId,
          fullName: 'Test',
          email: 'anna@example.test',
          phone: '3331234567',
        },
      });
    });
  });
});
