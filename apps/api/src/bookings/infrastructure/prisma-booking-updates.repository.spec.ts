import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { PrismaBookingUpdatesRepository } from './prisma-booking-updates.repository.js';

// MH-14 white box: the Prisma queries of the booking updates. The real filters and the time zone
// are checked against PostgreSQL in test/booking-updates.int-spec.ts.

const NOW = new Date('2026-12-17T10:00:00.000Z');

describe('PrismaBookingUpdatesRepository', () => {
  const client = {
    booking: { findUniqueOrThrow: vi.fn() },
    bookingUpdate: { create: vi.fn(), updateMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  const context = { client: () => client } as unknown as TransactionContext;
  const repository = new PrismaBookingUpdatesRepository(context);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('reads the booking with its slot in the hut time, its tables and its requirements', async () => {
    const vegan = { restrictions: ['VEGAN'], allergies: false, description: '' };
    client.booking.findUniqueOrThrow.mockResolvedValue({
      partySize: 4,
      slot: {
        date: new Date('2026-12-19T00:00:00.000Z'),
        startTime: new Date('1970-01-01T12:00:00.000Z'),
        endTime: new Date('1970-01-01T13:30:00.000Z'),
      },
      tables: [{ tableNumber: 2, assignedSeats: 4 }],
      requirements: [vegan],
    });

    await expect(repository.findSnapshot(7)).resolves.toEqual({
      slot: { date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
      partySize: 4,
      tables: [{ tableNumber: 2, assignedSeats: 4 }],
      requirements: [vegan],
    });
    expect(client.booking.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 7 } }),
    );
  });

  it('stores an update with who made it and what changed', async () => {
    const changes = { partySize: { before: 4, after: 6 } };
    await repository.record(7, 'STAFF', changes);
    expect(client.bookingUpdate.create).toHaveBeenCalledWith({
      data: { bookingId: 7, changedBy: 'STAFF', changes },
    });
  });

  it('maps the open updates to the API format, with the time as ISO text', async () => {
    const changes = { partySize: { before: 4, after: 6 } };
    client.$queryRaw.mockResolvedValue([
      {
        id: 12,
        changed_by: 'STAFF',
        created_at: new Date('2026-12-17T09:42:00.000Z'),
        changes,
        booking_id: 7,
        date: '2026-12-19',
        start_time: '12:00',
        end_time: '13:30',
      },
    ]);

    await expect(repository.findOpenOfHiker(3, 'Europe/Rome', NOW)).resolves.toEqual([
      {
        id: 12,
        changedBy: 'STAFF',
        createdAt: '2026-12-17T09:42:00.000Z',
        booking: { id: 7, date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
        changes,
      },
    ]);
  });

  it('closes only an open update of the hiker', async () => {
    client.bookingUpdate.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(repository.dismiss(12, 3, NOW)).resolves.toBe(true);
    expect(client.bookingUpdate.updateMany).toHaveBeenCalledWith({
      where: { id: 12, dismissedAt: null, booking: { hikerId: 3 } },
      data: { dismissedAt: NOW },
    });

    client.bookingUpdate.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.dismiss(12, 3, NOW)).resolves.toBe(false);
  });
});
