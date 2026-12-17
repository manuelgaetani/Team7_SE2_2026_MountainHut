import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { PrismaHikeAlertsRepository } from './prisma-hike-alerts.repository.js';

// MH-24 white box: the Prisma queries of the alerts. The hike columns hold the hut's local time as
// TIMESTAMP without time zone, mapped by Prisma to Dates in UTC with the same wall clock.
// Candidates of the check (R2, R3, R5, R8), the pop-ups of a staff member (R9) and their closing
// (R10). The constraints and the real filters are checked against PostgreSQL in
// test/hike-alerts.int-spec.ts.

const MAX_DB_INT = 2_147_483_647;
const NOW = new Date('2026-12-11T20:00:00.000Z');

describe('PrismaHikeAlertsRepository', () => {
  const client = {
    hike: { findMany: vi.fn() },
    hikeAlert: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    hikeAlertDismissal: { createMany: vi.fn() },
  };
  const context = { client: () => client } as unknown as TransactionContext;
  const repository = new PrismaHikeAlertsRepository(context);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('findOverdueCandidates', () => {
    it('reads the open hikes in the window that have not had the 6-hour alert', async () => {
      client.hike.findMany.mockResolvedValue([]);
      await repository.findOverdueCandidates('2026-12-10T19:00', '2026-12-11T23:00');
      expect(client.hike.findMany).toHaveBeenCalledWith({
        where: {
          completedAt: null,
          returnAt: {
            gte: new Date('2026-12-10T19:00:00.000Z'),
            lte: new Date('2026-12-11T23:00:00.000Z'),
          },
          alerts: { none: { kind: 'OVERDUE', hoursOverdue: 6 } },
        },
        select: {
          id: true,
          returnAt: true,
          alerts: {
            where: { kind: 'OVERDUE' },
            select: { hoursOverdue: true },
            orderBy: { hoursOverdue: 'desc' },
            take: 1,
          },
        },
        orderBy: [{ returnAt: 'asc' }, { id: 'asc' }],
      });
    });

    it('maps each hike to its expected return on the hut clock and its latest hour', async () => {
      client.hike.findMany.mockResolvedValue([
        { id: 12, returnAt: new Date('2026-12-11T18:00:00.000Z'), alerts: [{ hoursOverdue: 3 }] },
        { id: 13, returnAt: new Date('2026-12-11T18:30:00.000Z'), alerts: [] },
      ]);
      await expect(
        repository.findOverdueCandidates('2026-12-10T19:00', '2026-12-11T23:00'),
      ).resolves.toEqual([
        { hikeId: 12, returnAt: '2026-12-11T18:00', lastHours: 3 },
        { hikeId: 13, returnAt: '2026-12-11T18:30', lastHours: null },
      ]);
    });
  });

  describe('findReturnedCandidates', () => {
    it('reads the hikes completed since then, not cancelled, alerted and without RETURNED', async () => {
      client.hike.findMany.mockResolvedValue([{ id: 12 }, { id: 15 }]);
      const since = new Date('2026-12-10T20:00:00.000Z');

      await expect(repository.findReturnedCandidates(since)).resolves.toEqual([12, 15]);
      expect(client.hike.findMany).toHaveBeenCalledWith({
        where: {
          completedAt: { gte: since },
          cancelled: false,
          AND: [
            // Only a skipped hour means the staff were never told: no RETURNED alert.
            { alerts: { some: { kind: 'OVERDUE', skipped: false } } },
            { alerts: { none: { kind: 'RETURNED' } } },
          ],
        },
        select: { id: true },
        orderBy: { completedAt: 'asc' },
      });
    });
  });

  describe('findLastOverdueHours', () => {
    it('returns the highest OVERDUE hour of the hike, sent or skipped', async () => {
      client.hikeAlert.findFirst.mockResolvedValue({ hoursOverdue: 4 });
      await expect(repository.findLastOverdueHours(12)).resolves.toBe(4);
      expect(client.hikeAlert.findFirst).toHaveBeenCalledWith({
        where: { hikeId: 12, kind: 'OVERDUE' },
        select: { hoursOverdue: true },
        orderBy: { hoursOverdue: 'desc' },
      });
    });

    it('returns null when no OVERDUE alert is recorded', async () => {
      client.hikeAlert.findFirst.mockResolvedValue(null);
      await expect(repository.findLastOverdueHours(12)).resolves.toBeNull();
    });
  });

  describe('hasReturnedAlert', () => {
    it('is true when the hike has a RETURNED alert', async () => {
      client.hikeAlert.count.mockResolvedValue(1);
      await expect(repository.hasReturnedAlert(12)).resolves.toBe(true);
      expect(client.hikeAlert.count).toHaveBeenCalledWith({
        where: { hikeId: 12, kind: 'RETURNED' },
      });
    });

    it('is false when it has none', async () => {
      client.hikeAlert.count.mockResolvedValue(0);
      await expect(repository.hasReturnedAlert(12)).resolves.toBe(false);
    });
  });

  describe('createOverdue', () => {
    it.each([false, true])(
      'records the hour with skipped=%s and returns its id',
      async (skipped) => {
        client.hikeAlert.create.mockResolvedValue({ id: 31 });
        await expect(repository.createOverdue(12, 3, skipped, NOW)).resolves.toBe(31);
        expect(client.hikeAlert.create).toHaveBeenCalledWith({
          data: { hikeId: 12, kind: 'OVERDUE', hoursOverdue: 3, skipped, createdAt: NOW },
          select: { id: true },
        });
      },
    );
  });

  describe('createReturned', () => {
    it('records the RETURNED alert without hours and returns its id', async () => {
      client.hikeAlert.create.mockResolvedValue({ id: 32 });
      await expect(repository.createReturned(12, NOW)).resolves.toBe(32);
      expect(client.hikeAlert.create).toHaveBeenCalledWith({
        data: { hikeId: 12, kind: 'RETURNED', createdAt: NOW },
        select: { id: true },
      });
    });
  });

  describe('findForStaff', () => {
    const hike = {
      id: 12,
      destination: 'Monte Vettore',
      returnAt: new Date('2026-12-11T18:00:00.000Z'),
      completedAt: null,
      hiker: { fullName: 'Anna Bianchi', phone: '+39 333 111 2222' },
    };

    it('reads the sent alerts not closed by the member, hiding OVERDUE of completed hikes', async () => {
      client.hikeAlert.findMany.mockResolvedValue([]);
      await repository.findForStaff(5);
      expect(client.hikeAlert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            skipped: false,
            dismissals: { none: { userId: 5 } },
            OR: [{ kind: 'RETURNED' }, { hike: { completedAt: null } }],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('maps an OVERDUE alert of an open hike', async () => {
      client.hikeAlert.findMany.mockResolvedValue([
        { id: 31, kind: 'OVERDUE', hoursOverdue: 3, createdAt: NOW, hike },
      ]);
      await expect(repository.findForStaff(5)).resolves.toEqual([
        {
          id: 31,
          kind: 'OVERDUE',
          hoursOverdue: 3,
          createdAt: '2026-12-11T20:00:00.000Z',
          hike: {
            id: 12,
            destination: 'Monte Vettore',
            returnDate: '2026-12-11',
            returnTime: '18:00',
            completedAt: null,
          },
          hiker: { fullName: 'Anna Bianchi', phone: '+39 333 111 2222' },
        },
      ]);
    });

    it('maps a RETURNED alert with the completion time and a hiker without phone', async () => {
      client.hikeAlert.findMany.mockResolvedValue([
        {
          id: 32,
          kind: 'RETURNED',
          hoursOverdue: null,
          createdAt: NOW,
          hike: {
            ...hike,
            completedAt: new Date('2026-12-11T19:40:00.000Z'),
            hiker: { fullName: 'Anna Bianchi', phone: null },
          },
        },
      ]);
      const [alert] = await repository.findForStaff(5);
      expect(alert).toMatchObject({
        kind: 'RETURNED',
        hoursOverdue: null,
        hike: { completedAt: '2026-12-11T19:40:00.000Z' },
        hiker: { phone: null },
      });
    });
  });

  describe('dismiss', () => {
    it.each([0, -1, 1.5, Number.NaN, MAX_DB_INT + 1])(
      'returns false for the invalid id %s without querying',
      async (id) => {
        await expect(repository.dismiss(id, 5, NOW)).resolves.toBe(false);
        expect(client.hikeAlert.findFirst).not.toHaveBeenCalled();
        expect(client.hikeAlertDismissal.createMany).not.toHaveBeenCalled();
      },
    );

    it('accepts the highest database id', async () => {
      client.hikeAlert.findFirst.mockResolvedValue({ id: MAX_DB_INT });
      await expect(repository.dismiss(MAX_DB_INT, 5, NOW)).resolves.toBe(true);
    });

    it('returns false for an alert that does not exist or was skipped', async () => {
      client.hikeAlert.findFirst.mockResolvedValue(null);
      await expect(repository.dismiss(31, 5, NOW)).resolves.toBe(false);
      expect(client.hikeAlert.findFirst).toHaveBeenCalledWith({
        where: { id: 31, skipped: false },
        select: { id: true },
      });
      expect(client.hikeAlertDismissal.createMany).not.toHaveBeenCalled();
    });

    it('records the close for the member, ignoring a close already recorded', async () => {
      client.hikeAlert.findFirst.mockResolvedValue({ id: 31 });
      await expect(repository.dismiss(31, 5, NOW)).resolves.toBe(true);
      expect(client.hikeAlertDismissal.createMany).toHaveBeenCalledWith({
        data: [{ alertId: 31, userId: 5, dismissedAt: NOW }],
        skipDuplicates: true,
      });
    });
  });
});
