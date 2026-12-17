import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import type { NewHike } from '../domain/hike.js';
import { PrismaHikesRepository } from './prisma-hikes.repository.js';

// MH-20 white box: the Prisma queries of the registration (R1, R6, R8), of the hut's list (R7),
// of the hiker's hikes (R10) and of the staff list (R11). MH-21: the read by id and the
// check-in. The columns hold the hut's local time
// as TIMESTAMP without time zone: Prisma maps them to Dates in UTC with the same wall clock.
// MH-22 white box: the lock and the completion of a hike, and completed hikes left out of the
// overlap check (R5, R6, R8).
// MH-23 white box: the party size and the party members stored with the hike, in the order
// given, and read back (ordered by position) wherever the hike is returned.
// MH-25 white box: the hike read with its party and its hiker, notes included.

const MAX_DB_INT = 2_147_483_647;

// MH-23: what the repository asks Prisma for the members: both names and phone, by position.
const WITH_PARTY = {
  partyMembers: {
    select: { firstName: true, lastName: true, phone: true },
    orderBy: { position: 'asc' },
  },
};

const row = {
  id: 12,
  hikerId: 7,
  predefinedHikeId: 2,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureAt: new Date('2026-11-28T08:00:00.000Z'),
  returnAt: new Date('2026-11-28T17:30:00.000Z'),
  completedAt: null,
  cancelled: false,
  partySize: null,
  partyMembers: [],
  createdAt: new Date('2026-11-27T14:45:00.000Z'),
};

const hike = {
  id: 12,
  hikerId: 7,
  predefinedHikeId: 2,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureAt: '2026-11-28T08:00',
  returnAt: '2026-11-28T17:30',
  completedAt: null,
  cancelled: false,
  partySize: null,
  partyMembers: [],
};

const invalidIds = [0, -1, 1.5, Number.NaN, MAX_DB_INT + 1];

describe('PrismaHikesRepository', () => {
  const client = {
    $queryRaw: vi.fn(),
    hiker: { findUnique: vi.fn() },
    hike: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    predefinedHike: { count: vi.fn(), findMany: vi.fn() },
  };
  // The repository reads the client of the current unit of work from the context.
  const context = { client: () => client } as unknown as TransactionContext;
  const repository = new PrismaHikesRepository(context);

  // $queryRaw is a tagged template: the SQL text comes first, then the bound values.
  const rawCall = () => client.$queryRaw.mock.calls[0] as [readonly string[], ...unknown[]];

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('findHikerIdByUserId', () => {
    it('returns the id of the hiker profile of the user', async () => {
      client.hiker.findUnique.mockResolvedValue({ id: 7 });
      await expect(repository.findHikerIdByUserId(1)).resolves.toBe(7);
      expect(client.hiker.findUnique).toHaveBeenCalledWith({
        where: { userId: 1 },
        select: { id: true },
      });
    });

    it('returns null when the user has no hiker profile', async () => {
      client.hiker.findUnique.mockResolvedValue(null);
      await expect(repository.findHikerIdByUserId(1)).resolves.toBeNull();
    });

    it.each(invalidIds)('returns null for the user id %s without querying', async (userId) => {
      await expect(repository.findHikerIdByUserId(userId)).resolves.toBeNull();
      expect(client.hiker.findUnique).not.toHaveBeenCalled();
    });

    it('queries the largest valid id', async () => {
      client.hiker.findUnique.mockResolvedValue(null);
      await repository.findHikerIdByUserId(MAX_DB_INT);
      expect(client.hiker.findUnique).toHaveBeenCalledTimes(1);
    });
  });

  describe('lockHiker', () => {
    it('locks the row of the hiker with a bound parameter', async () => {
      client.$queryRaw.mockResolvedValue([{ id: 7 }]);
      await expect(repository.lockHiker(7)).resolves.toBeUndefined();
      const [strings, ...values] = rawCall();
      const sql = strings.join('?').replace(/\s+/g, ' ');
      expect(sql).toBe('SELECT id FROM hikers WHERE id = ? FOR UPDATE');
      expect(values).toEqual([7]);
    });

    it('propagates a database error', async () => {
      const failure = new Error('lock timeout');
      client.$queryRaw.mockRejectedValue(failure);
      await expect(repository.lockHiker(7)).rejects.toBe(failure);
    });
  });

  describe('findOverlapping', () => {
    it('looks for a hike of the hiker that starts before the end and ends after the start', async () => {
      client.hike.findFirst.mockResolvedValue(null);
      await repository.findOverlapping(7, '2026-11-28T08:00', '2026-11-28T17:30');
      expect(client.hike.findFirst).toHaveBeenCalledWith({
        where: {
          hikerId: 7,
          completedAt: null,
          departureAt: { lt: new Date('2026-11-28T17:30:00.000Z') },
          returnAt: { gt: new Date('2026-11-28T08:00:00.000Z') },
        },
        orderBy: { departureAt: 'asc' },
      });
    });

    it('uses strict comparisons, so touching hikes do not overlap', async () => {
      client.hike.findFirst.mockResolvedValue(null);
      await repository.findOverlapping(7, '2026-11-28T08:00', '2026-11-28T17:30');
      const { where } = client.hike.findFirst.mock.calls[0][0] as {
        where: { departureAt: object; returnAt: object };
      };
      expect(Object.keys(where.departureAt)).toEqual(['lt']);
      expect(Object.keys(where.returnAt)).toEqual(['gt']);
    });

    it('returns the overlapping hike with local moments', async () => {
      client.hike.findFirst.mockResolvedValue(row);
      await expect(
        repository.findOverlapping(7, '2026-11-28T10:00', '2026-11-28T12:00'),
      ).resolves.toEqual(hike);
    });

    it('returns null when nothing overlaps', async () => {
      client.hike.findFirst.mockResolvedValue(null);
      await expect(
        repository.findOverlapping(7, '2026-11-28T10:00', '2026-11-28T12:00'),
      ).resolves.toBeNull();
    });
  });

  describe('predefinedHikeExists', () => {
    it('is true when the predefined hike exists', async () => {
      client.predefinedHike.count.mockResolvedValue(1);
      await expect(repository.predefinedHikeExists(2)).resolves.toBe(true);
      expect(client.predefinedHike.count).toHaveBeenCalledWith({ where: { id: 2 } });
    });

    it('is false when it does not exist', async () => {
      client.predefinedHike.count.mockResolvedValue(0);
      await expect(repository.predefinedHikeExists(99)).resolves.toBe(false);
    });

    it.each(invalidIds)('is false for the id %s without querying', async (id) => {
      await expect(repository.predefinedHikeExists(id)).resolves.toBe(false);
      expect(client.predefinedHike.count).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('stores the hike with the local moments as UTC wall clock and maps it back', async () => {
      client.hike.create.mockResolvedValue(row);
      const newHike: NewHike = {
        hikerId: hike.hikerId,
        predefinedHikeId: hike.predefinedHikeId,
        destination: hike.destination,
        route: hike.route,
        passagePoints: hike.passagePoints,
        departureAt: hike.departureAt,
        returnAt: hike.returnAt,
      };
      await expect(repository.create(newHike)).resolves.toEqual(hike);
      expect(client.hike.create).toHaveBeenCalledWith({
        data: {
          hikerId: 7,
          predefinedHikeId: 2,
          destination: 'Monte Vettore',
          route: 'From Forca di Presta',
          passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
          departureAt: new Date('2026-11-28T08:00:00.000Z'),
          returnAt: new Date('2026-11-28T17:30:00.000Z'),
          partySize: null,
          partyMembers: { create: [] },
        },
        include: WITH_PARTY,
      });
    });

    it('keeps the local wall clock in summer time too', async () => {
      client.hike.create.mockResolvedValue({
        ...row,
        departureAt: new Date('2026-07-15T06:00:00.000Z'),
        returnAt: new Date('2026-07-15T20:00:00.000Z'),
      });
      const res = await repository.create({
        ...hike,
        departureAt: '2026-07-15T06:00',
        returnAt: '2026-07-15T20:00',
      });
      const data = (client.hike.create.mock.calls[0][0] as { data: { departureAt: Date } }).data;
      expect(data.departureAt.toISOString()).toBe('2026-07-15T06:00:00.000Z');
      expect(res.departureAt).toBe('2026-07-15T06:00');
    });

    it('stores a hike without predefined hike and without passage points', async () => {
      client.hike.create.mockResolvedValue({ ...row, predefinedHikeId: null, passagePoints: [] });
      const res = await repository.create({ ...hike, predefinedHikeId: null, passagePoints: [] });
      expect(client.hike.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ predefinedHikeId: null, passagePoints: [] }),
        include: WITH_PARTY,
      });
      expect(res).toMatchObject({ predefinedHikeId: null, passagePoints: [] });
    });
  });

  // MH-22: the hike locked before it is completed.
  describe('lockHike', () => {
    it('locks the row of the hike with a bound parameter, then reads it', async () => {
      client.$queryRaw.mockResolvedValue([{ id: 12 }]);
      client.hike.findUnique.mockResolvedValue(row);
      await expect(repository.lockHike(12)).resolves.toEqual(hike);
      const [strings, ...values] = rawCall();
      const sql = strings.join('?').replace(/\s+/g, ' ');
      expect(sql).toBe('SELECT id FROM hikes WHERE id = ? FOR UPDATE');
      expect(values).toEqual([12]);
      expect(client.hike.findUnique).toHaveBeenCalledWith({
        where: { id: 12 },
        include: WITH_PARTY,
      });
      // The lock comes first, so the hike is read once nobody else can change it.
      expect(client.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        client.hike.findUnique.mock.invocationCallOrder[0],
      );
    });

    it('returns null when the hike does not exist', async () => {
      client.$queryRaw.mockResolvedValue([]);
      client.hike.findUnique.mockResolvedValue(null);
      await expect(repository.lockHike(12)).resolves.toBeNull();
    });

    it('maps a completed hike with the instant as an ISO timestamp', async () => {
      client.$queryRaw.mockResolvedValue([{ id: 12 }]);
      client.hike.findUnique.mockResolvedValue({
        ...row,
        completedAt: new Date('2026-11-28T15:20:00.000Z'),
        cancelled: false,
      });
      await expect(repository.lockHike(12)).resolves.toMatchObject({
        completedAt: '2026-11-28T15:20:00.000Z',
        cancelled: false,
      });
    });

    it.each(invalidIds)('returns null for the id %s without querying', async (id) => {
      await expect(repository.lockHike(id)).resolves.toBeNull();
      expect(client.$queryRaw).not.toHaveBeenCalled();
      expect(client.hike.findUnique).not.toHaveBeenCalled();
    });

    it('queries the largest valid id', async () => {
      client.$queryRaw.mockResolvedValue([]);
      client.hike.findUnique.mockResolvedValue(null);
      await repository.lockHike(MAX_DB_INT);
      expect(client.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('propagates a database error', async () => {
      const failure = new Error('lock timeout');
      client.$queryRaw.mockRejectedValue(failure);
      await expect(repository.lockHike(12)).rejects.toBe(failure);
    });
  });

  describe('complete', () => {
    const at = new Date('2026-11-28T15:20:00.000Z');

    it('stores the instant of the completion and maps the hike back', async () => {
      client.hike.update.mockResolvedValue({ ...row, completedAt: at, cancelled: false });
      await expect(repository.complete(12, at, false)).resolves.toEqual({
        ...hike,
        completedAt: '2026-11-28T15:20:00.000Z',
        cancelled: false,
      });
      expect(client.hike.update).toHaveBeenCalledWith({
        where: { id: 12 },
        data: { completedAt: at, cancelled: false },
        include: WITH_PARTY,
      });
    });

    it('stores a cancellation', async () => {
      client.hike.update.mockResolvedValue({ ...row, completedAt: at, cancelled: true });
      await expect(repository.complete(12, at, true)).resolves.toMatchObject({ cancelled: true });
      expect(client.hike.update).toHaveBeenCalledWith({
        where: { id: 12 },
        data: { completedAt: at, cancelled: true },
        include: WITH_PARTY,
      });
    });

    it('propagates a database error', async () => {
      const failure = new Error('record to update not found');
      client.hike.update.mockRejectedValue(failure);
      await expect(repository.complete(12, at, false)).rejects.toBe(failure);
    });
  });

  describe('findByHiker', () => {
    it('maps the check-in time of the hikes (MH-21)', async () => {
      const at = new Date('2026-11-28T07:05:00.000Z');
      client.hike.findMany.mockResolvedValue([{ ...row, checkedInAt: at }]);
      const [found] = await repository.findByHiker(7);
      expect(found.checkedInAt).toEqual(at);
    });

    it('returns the hikes of the hiker, the latest departure first', async () => {
      client.hike.findMany.mockResolvedValue([row]);
      await expect(repository.findByHiker(7)).resolves.toEqual([hike]);
      expect(client.hike.findMany).toHaveBeenCalledWith({
        where: { hikerId: 7 },
        include: WITH_PARTY,
        orderBy: [{ departureAt: 'desc' }, { id: 'desc' }],
      });
    });

    it.each(invalidIds)('returns an empty list for the id %s without querying', async (id) => {
      await expect(repository.findByHiker(id)).resolves.toEqual([]);
      expect(client.hike.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findAllWithHiker', () => {
    const hiker = {
      id: 7,
      fullName: 'Anna Bianchi',
      phone: '+39 333 111 2222',
      emergencyContact: 'Marco Bianchi',
      user: { email: 'anna@example.test' },
    };

    it('reads every hike with the contacts of its hiker, the latest departure first', async () => {
      client.hike.findMany.mockResolvedValue([]);
      await repository.findAllWithHiker();
      expect(client.hike.findMany).toHaveBeenCalledWith({
        include: {
          ...WITH_PARTY,
          hiker: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              emergencyContact: true,
              user: { select: { email: true } },
            },
          },
        },
        orderBy: [{ departureAt: 'desc' }, { id: 'desc' }],
      });
    });

    it('maps the hiker with the email of the account', async () => {
      client.hike.findMany.mockResolvedValue([{ ...row, hiker }]);
      await expect(repository.findAllWithHiker()).resolves.toEqual([
        {
          ...hike,
          hiker: {
            id: 7,
            fullName: 'Anna Bianchi',
            email: 'anna@example.test',
            phone: '+39 333 111 2222',
            emergencyContact: 'Marco Bianchi',
          },
        },
      ]);
    });

    it('gives a null email for a temporary hiker without an account', async () => {
      client.hike.findMany.mockResolvedValue([
        { ...row, hiker: { ...hiker, phone: null, emergencyContact: null, user: null } },
      ]);
      const [result] = await repository.findAllWithHiker();
      expect(result.hiker).toEqual({
        id: 7,
        fullName: 'Anna Bianchi',
        email: null,
        phone: null,
        emergencyContact: null,
      });
    });
  });

  describe('findById (MH-21)', () => {
    it('reads the hike by id and maps it with local moments', async () => {
      client.hike.findUnique.mockResolvedValue({ ...row, checkedInAt: null });
      await expect(repository.findById(12)).resolves.toEqual({ ...hike, checkedInAt: null });
      expect(client.hike.findUnique).toHaveBeenCalledWith({
        where: { id: 12 },
        include: WITH_PARTY,
      });
    });

    it('keeps the check-in instant as it is: it is a real instant, not a local time', async () => {
      const at = new Date('2026-11-28T07:05:30.123Z');
      client.hike.findUnique.mockResolvedValue({ ...row, checkedInAt: at });
      const found = await repository.findById(12);
      expect(found?.checkedInAt).toEqual(at);
      expect(found?.departureAt).toBe('2026-11-28T08:00');
    });

    it('returns null when the hike does not exist', async () => {
      client.hike.findUnique.mockResolvedValue(null);
      await expect(repository.findById(999)).resolves.toBeNull();
    });

    it.each(invalidIds)('returns null for the id %s without querying', async (id) => {
      await expect(repository.findById(id)).resolves.toBeNull();
      expect(client.hike.findUnique).not.toHaveBeenCalled();
    });

    it('queries the largest valid id', async () => {
      client.hike.findUnique.mockResolvedValue(null);
      await repository.findById(MAX_DB_INT);
      expect(client.hike.findUnique).toHaveBeenCalledWith({
        where: { id: MAX_DB_INT },
        include: WITH_PARTY,
      });
    });
  });

  describe('findWithEmergencyContact (MH-25)', () => {
    const hiker = {
      id: 7,
      fullName: 'Anna Bianchi',
      phone: '+39 333 111 2222',
      emergencyContact: 'Marco Bianchi',
      notes: 'Asthma, carries an inhaler',
      user: { email: 'anna@example.test' },
    };
    // The party in the order given, and the hiker with the notes the staff list leaves out.
    const WITH_EMERGENCY_CONTACT = {
      ...WITH_PARTY,
      hiker: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          emergencyContact: true,
          notes: true,
          user: { select: { email: true } },
        },
      },
    };

    it('reads the hike by id with its party and its hiker, notes included', async () => {
      const partyMembers = [{ firstName: 'Luca', lastName: 'Verdi', phone: null }];
      const checkedInAt = new Date('2026-11-28T07:05:30.000Z');
      client.hike.findUnique.mockResolvedValue({
        ...row,
        checkedInAt,
        partySize: 2,
        partyMembers,
        hiker,
      });
      await expect(repository.findWithEmergencyContact(12)).resolves.toEqual({
        ...hike,
        checkedInAt,
        partySize: 2,
        partyMembers,
        hiker: {
          id: 7,
          fullName: 'Anna Bianchi',
          email: 'anna@example.test',
          phone: '+39 333 111 2222',
          emergencyContact: 'Marco Bianchi',
          notes: 'Asthma, carries an inhaler',
        },
      });
      expect(client.hike.findUnique).toHaveBeenCalledExactlyOnceWith({
        where: { id: 12 },
        include: WITH_EMERGENCY_CONTACT,
      });
    });

    it('gives null for what a temporary hiker without an account does not have', async () => {
      client.hike.findUnique.mockResolvedValue({
        ...row,
        hiker: { ...hiker, phone: null, emergencyContact: null, notes: null, user: null },
      });
      const found = await repository.findWithEmergencyContact(12);
      expect(found?.hiker).toEqual({
        id: 7,
        fullName: 'Anna Bianchi',
        email: null,
        phone: null,
        emergencyContact: null,
        notes: null,
      });
    });

    it('returns null when the hike does not exist', async () => {
      client.hike.findUnique.mockResolvedValue(null);
      await expect(repository.findWithEmergencyContact(999)).resolves.toBeNull();
    });

    it.each(invalidIds)('returns null for the id %s without querying', async (id) => {
      await expect(repository.findWithEmergencyContact(id)).resolves.toBeNull();
      expect(client.hike.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('markCheckedIn (MH-21)', () => {
    const at = new Date('2026-11-28T09:00:00.000Z');

    it('sets the check-in only on a hike that has none, in a single update', async () => {
      client.hike.updateMany.mockResolvedValue({ count: 1 });
      await expect(repository.markCheckedIn(12, at)).resolves.toBeUndefined();
      expect(client.hike.updateMany).toHaveBeenCalledTimes(1);
      expect(client.hike.updateMany).toHaveBeenCalledWith({
        where: { id: 12, checkedInAt: null },
        data: { checkedInAt: at },
      });
    });

    it('does not fail when another check-in came first and nothing is updated', async () => {
      client.hike.updateMany.mockResolvedValue({ count: 0 });
      await expect(repository.markCheckedIn(12, at)).resolves.toBeUndefined();
    });

    it('propagates a database error', async () => {
      const failure = new Error('connection lost');
      client.hike.updateMany.mockRejectedValue(failure);
      await expect(repository.markCheckedIn(12, at)).rejects.toBe(failure);
    });
  });

  // MH-23: the party of the hike.
  describe('party (MH-23)', () => {
    const members = [
      { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
      { firstName: 'Luca', lastName: 'Verdi', phone: null },
      { firstName: 'Giulia', lastName: 'Neri', phone: '+39 347 000 1111' },
    ];

    it('stores the party size and creates the members in the order given', async () => {
      client.hike.create.mockResolvedValue({ ...row, partySize: 4, partyMembers: members });
      const res = await repository.create({ ...hike, partySize: 4, partyMembers: members });
      expect(client.hike.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          partySize: 4,
          partyMembers: {
            create: [
              { position: 0, firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
              { position: 1, firstName: 'Luca', lastName: 'Verdi', phone: null },
              { position: 2, firstName: 'Giulia', lastName: 'Neri', phone: '+39 347 000 1111' },
            ],
          },
        }),
        include: WITH_PARTY,
      });
      expect(res).toMatchObject({ partySize: 4, partyMembers: members });
    });

    it('stores a null party size and no member when the hiker gave none', async () => {
      client.hike.create.mockResolvedValue(row);
      // A hike as before MH-23: neither the party size nor the members.
      const withoutParty: NewHike = {
        hikerId: hike.hikerId,
        predefinedHikeId: hike.predefinedHikeId,
        destination: hike.destination,
        route: hike.route,
        passagePoints: hike.passagePoints,
        departureAt: hike.departureAt,
        returnAt: hike.returnAt,
      };
      const res = await repository.create(withoutParty);
      expect(client.hike.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ partySize: null, partyMembers: { create: [] } }),
        include: WITH_PARTY,
      });
      expect(res).toMatchObject({ partySize: null, partyMembers: [] });
    });

    it('stores the members without the party size, and the size without members', async () => {
      client.hike.create.mockResolvedValue(row);
      await repository.create({ ...hike, partySize: null, partyMembers: [members[1]] });
      await repository.create({ ...hike, partySize: 3, partyMembers: [] });
      const [first, second] = client.hike.create.mock.calls.map(
        (call) => (call[0] as { data: { partySize: unknown; partyMembers: unknown } }).data,
      );
      expect(first).toMatchObject({
        partySize: null,
        partyMembers: {
          create: [{ position: 0, firstName: 'Luca', lastName: 'Verdi', phone: null }],
        },
      });
      expect(second).toMatchObject({ partySize: 3, partyMembers: { create: [] } });
    });

    it('reads the members back with the hike, as Prisma orders them', async () => {
      client.hike.findUnique.mockResolvedValue({ ...row, partySize: 4, partyMembers: members });
      await expect(repository.findById(12)).resolves.toEqual({
        ...hike,
        partySize: 4,
        partyMembers: members,
      });
    });

    it('returns the party of the hikes of the hiker and of the staff list', async () => {
      const party = { partySize: 2, partyMembers: [members[0]] };
      client.hike.findMany.mockResolvedValueOnce([{ ...row, ...party }]);
      client.hike.findMany.mockResolvedValueOnce([
        {
          ...row,
          ...party,
          hiker: {
            id: 7,
            fullName: 'Anna Bianchi',
            phone: null,
            emergencyContact: null,
            user: null,
          },
        },
      ]);
      const [mine] = await repository.findByHiker(7);
      const [forStaff] = await repository.findAllWithHiker();
      expect(mine).toMatchObject(party);
      expect(forStaff).toMatchObject(party);
    });

    it('returns the party of a locked and of a completed hike', async () => {
      const party = { partySize: 3, partyMembers: members.slice(0, 2) };
      client.$queryRaw.mockResolvedValue([{ id: 12 }]);
      client.hike.findUnique.mockResolvedValue({ ...row, ...party });
      client.hike.update.mockResolvedValue({ ...row, ...party, cancelled: true });
      await expect(repository.lockHike(12)).resolves.toMatchObject(party);
      await expect(
        repository.complete(12, new Date('2026-11-28T15:20:00.000Z'), true),
      ).resolves.toMatchObject(party);
    });

    describe('replaceParty', () => {
      it('replaces size and members in one update, the new members in order', async () => {
        client.hike.update.mockResolvedValue({
          ...row,
          partySize: 3,
          partyMembers: members.slice(0, 2),
        });
        const res = await repository.replaceParty(12, {
          partySize: 3,
          partyMembers: members.slice(0, 2),
        });
        expect(client.hike.update).toHaveBeenCalledWith({
          where: { id: 12 },
          data: {
            partySize: 3,
            partyMembers: {
              deleteMany: {},
              create: [
                { position: 0, firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
                { position: 1, firstName: 'Luca', lastName: 'Verdi', phone: null },
              ],
            },
          },
          include: WITH_PARTY,
        });
        expect(res).toEqual({ ...hike, partySize: 3, partyMembers: members.slice(0, 2) });
      });

      it('removes every member and the size with an empty party', async () => {
        client.hike.update.mockResolvedValue(row);
        const res = await repository.replaceParty(12, { partySize: null, partyMembers: [] });
        expect(client.hike.update).toHaveBeenCalledWith({
          where: { id: 12 },
          data: { partySize: null, partyMembers: { deleteMany: {}, create: [] } },
          include: WITH_PARTY,
        });
        expect(res).toMatchObject({ partySize: null, partyMembers: [] });
      });

      it('numbers the new members from 0 again', async () => {
        client.hike.update.mockResolvedValue(row);
        await repository.replaceParty(12, { partySize: null, partyMembers: [members[2]] });
        const [arg] = client.hike.update.mock.calls[0] as [
          { data: { partyMembers: { create: { position: number }[] } } },
        ];
        expect(arg.data.partyMembers.create.map((m) => m.position)).toEqual([0]);
      });
    });

    it('does not read the members for the overlap check, and maps none', async () => {
      // Without the include, Prisma returns the row without the members.
      const overlapRow: Partial<typeof row> = { ...row, partySize: null };
      delete overlapRow.partyMembers;
      client.hike.findFirst.mockResolvedValue({ ...overlapRow, partySize: 2 });
      const clash = await repository.findOverlapping(7, '2026-11-28T10:00', '2026-11-28T12:00');
      expect(client.hike.findFirst.mock.calls[0][0]).not.toHaveProperty('include');
      expect(clash).toMatchObject({ partySize: 2, partyMembers: [] });
    });
  });

  describe('findPredefined', () => {
    it('lists the hut hikes by destination and route', async () => {
      const list = [{ id: 2, destination: 'Monte Vettore', route: 'From Foce', passagePoints: [] }];
      client.predefinedHike.findMany.mockResolvedValue(list);
      await expect(repository.findPredefined()).resolves.toEqual(list);
      expect(client.predefinedHike.findMany).toHaveBeenCalledWith({
        select: { id: true, destination: true, route: true, passagePoints: true },
        orderBy: [{ destination: 'asc' }, { route: 'asc' }],
      });
    });
  });
});
