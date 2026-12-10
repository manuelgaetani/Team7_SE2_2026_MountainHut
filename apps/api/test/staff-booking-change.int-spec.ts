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

  describe('tables chosen by the staff (R2)', () => {
    it('makes room by moving another party first', async () => {
      // Tables of 2, 4 and 6 seats. Bruno's 4 must become 6, but table 3 holds Anna's 2.
      const anna = await createHiker(prisma, 'anna@example.test');
      const bruno = await createHiker(prisma, 'bruno@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [2, 4, 6]);
      const a = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 3, assignedSeats: 2 },
      ]);
      const b = await createBooking(prisma, bruno.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 4 },
      ]);
      const sixAtTable3 = { partySize: 6, tables: [{ tableNumber: 3, assignedSeats: 6 }] };

      await expect(change.execute(b, sixAtTable3, NOW)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      await change.execute(a, { tables: [{ tableNumber: 1, assignedSeats: 2 }] }, NOW);
      await change.execute(b, sixAtTable3, NOW);

      expect(await tablesOf(a)).toEqual(['1:2']);
      expect(await tablesOf(b)).toEqual(['3:6']);
      expect(await seatsAt(slot, 2)).toBe(0);
    });

    it('splits a party over its own full table and a free one, stored by table number', async () => {
      // Table 1 is full with the party itself: its own seats count as free.
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 4 },
      ]);

      const result = await change.execute(
        booking,
        {
          tables: [
            { tableNumber: 2, assignedSeats: 2 },
            { tableNumber: 1, assignedSeats: 2 },
          ],
        },
        NOW,
      );

      expect(result.tables).toEqual([
        { tableNumber: 1, assignedSeats: 2 },
        { tableNumber: 2, assignedSeats: 2 },
      ]);
      expect(await tablesOf(booking)).toEqual(['1:2', '2:2']);
    });

    it('refuses a table of another slot (422), changing nothing', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const lunch = await createSlot(prisma, DAY, '12:00', '14:00', [4]);
      await createSlot(prisma, DAY, '19:00', '21:00', [4, 6]);
      const booking = await createBooking(prisma, anna.hikerId, lunch, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);
      const before = await snapshot(booking);

      await expect(
        change.execute(booking, { tables: [{ tableNumber: 2, assignedSeats: 2 }] }, NOW),
      ).rejects.toMatchObject({ code: 'UNPROCESSABLE', message: 'Table 2 is not in the slot' });

      expect(await snapshot(booking)).toEqual(before);
    });
  });

  describe('people added or removed (R3)', () => {
    it('keeps a larger party at its table while it fits there', async () => {
      // A hiker's change (MH-06) would move the 5 people to table 1, the smallest that fits.
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [6, 8]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 2, assignedSeats: 3 },
      ]);

      await change.execute(booking, { partySize: 5 }, NOW);

      expect(await tablesOf(booking)).toEqual(['2:5']);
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
    it('lets only one of two moves take the last seats of a table, without overbooking', async () => {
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
      // Table 2 has 2 free seats: both parties ask for them.
      const toTable2 = { tables: [{ tableNumber: 2, assignedSeats: 2 }] };

      const results = await Promise.allSettled([
        change.execute(a, toTable2, NOW),
        change.execute(b, toTable2, NOW),
      ]);

      const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect(refused[0].reason).toMatchObject({ code: 'CONFLICT' });
      expect(await seatsAt(slot, 2)).toBe(4);
      expect(await seatsAt(slot, 1)).toBe(2);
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
        change.execute(
          booking,
          { partySize: 3, tables: [{ tableNumber: 2, assignedSeats: 3 }], requirements: [] },
          NOW,
        ),
      ).rejects.toThrow('database down');

      // The old tables, deleted before the failure, are back with the old party size.
      expect(await snapshot(booking)).toEqual(before);
      expect(mailer.sent).toEqual([]);
    });
  });

  describe('change email (R8)', () => {
    it('emails the hiker the new tables, recorded as a change', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const slot = await createSlot(prisma, DAY, '19:00', '21:00', [4, 4]);
      const booking = await createBooking(prisma, anna.hikerId, slot, 'CONFIRMED', [
        { tableNumber: 1, assignedSeats: 2 },
      ]);

      await change.execute(
        booking,
        {
          partySize: 4,
          tables: [
            { tableNumber: 1, assignedSeats: 3 },
            { tableNumber: 2, assignedSeats: 1 },
          ],
        },
        NOW,
      );
      await emailsSettled();

      expect(mailer.sent).toHaveLength(1);
      const [email] = mailer.sent;
      expect(email.to).toBe('anna@example.test');
      expect(email.subject).toMatch(new RegExp(`^Booking n. ${booking} changed - `));
      expect(email.text).toContain('Tables: 1 (3 people), 2 (1 person)');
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
