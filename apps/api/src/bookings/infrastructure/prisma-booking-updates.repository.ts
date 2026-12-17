import { Injectable } from '@nestjs/common';
import type { BookingUpdate, BookingUpdateChanges, PartyRequirement } from '@mountain-hut/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { fromDbDate, fromDbTime } from '../../infrastructure/prisma/db-time.js';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { BookingUpdatesRepository } from '../application/booking-updates.repository.port.js';
import type { ChangedBy } from '../application/booking-updates.repository.port.js';
import type { BookingChanges, BookingSnapshot } from '../domain/booking-changes.js';

// Uses the transaction of the current unit of work, or the plain client outside one.
@Injectable()
export class PrismaBookingUpdatesRepository extends BookingUpdatesRepository {
  constructor(private readonly context: TransactionContext) {
    super();
  }

  private db() {
    return this.context.client();
  }

  async findSnapshot(bookingId: number): Promise<BookingSnapshot> {
    const booking = await this.db().booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        partySize: true,
        slot: { select: { date: true, startTime: true, endTime: true } },
        tables: {
          select: { tableNumber: true, assignedSeats: true },
          orderBy: { tableNumber: 'asc' },
        },
        requirements: {
          select: { restrictions: true, allergies: true, description: true },
          orderBy: { id: 'asc' },
        },
      },
    });
    return {
      slot: {
        date: fromDbDate(booking.slot.date),
        startTime: fromDbTime(booking.slot.startTime),
        endTime: fromDbTime(booking.slot.endTime),
      },
      partySize: booking.partySize,
      tables: booking.tables,
      // Only codes of DIETARY_OPTIONS are stored: the schema checks them before the insert.
      requirements: booking.requirements as PartyRequirement[],
    };
  }

  async record(bookingId: number, changedBy: ChangedBy, changes: BookingChanges): Promise<void> {
    await this.db().bookingUpdate.create({
      data: { bookingId, changedBy, changes: changes as Prisma.InputJsonValue },
    });
  }

  async findOpenOfHiker(hikerId: number, timeZone: string, now: Date): Promise<BookingUpdate[]> {
    const rows = await this.db().$queryRaw<
      {
        id: number;
        changed_by: ChangedBy;
        created_at: Date;
        changes: BookingUpdateChanges;
        booking_id: number;
        date: string;
        start_time: string;
        end_time: string;
      }[]
    >`
      SELECT u.id,
             u.changed_by::text AS changed_by,
             u.created_at,
             u.changes,
             b.id AS booking_id,
             to_char(s.date, 'YYYY-MM-DD') AS date,
             to_char(s.start_time, 'HH24:MI') AS start_time,
             to_char(s.end_time, 'HH24:MI') AS end_time
      FROM booking_updates u
      JOIN bookings b ON b.id = u.booking_id
      JOIN slots s ON s.id = b.slot_id
      WHERE b.hiker_id = ${hikerId}
        AND u.dismissed_at IS NULL
        AND b.status IN ('CONFIRMED', 'PENDING')
        AND ((s.date + s.start_time) AT TIME ZONE ${timeZone}::text) > ${now}
      ORDER BY u.created_at DESC, u.id DESC`;

    return rows.map((r) => ({
      id: r.id,
      changedBy: r.changed_by,
      createdAt: r.created_at.toISOString(),
      booking: { id: r.booking_id, date: r.date, startTime: r.start_time, endTime: r.end_time },
      changes: r.changes,
    }));
  }

  async dismiss(id: number, hikerId: number, now: Date): Promise<boolean> {
    const { count } = await this.db().bookingUpdate.updateMany({
      where: { id, dismissedAt: null, booking: { hikerId } },
      data: { dismissedAt: now },
    });
    return count === 1;
  }
}
