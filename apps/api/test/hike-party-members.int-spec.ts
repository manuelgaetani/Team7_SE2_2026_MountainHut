import type { RegisterHikeData, RegisteredHike } from '@mountain-hut/shared';
import { loadAppConfig } from '../src/config/app-config.js';
import { CheckInHike } from '../src/hikes/application/check-in-hike.js';
import { CheckOverdueHikes } from '../src/hikes/application/check-overdue-hikes.js';
import { CompleteHike } from '../src/hikes/application/complete-hike.js';
import { ListHikesForStaff } from '../src/hikes/application/list-hikes-for-staff.js';
import { ListMyHikes } from '../src/hikes/application/list-my-hikes.js';
import { RegisterHike } from '../src/hikes/application/register-hike.js';
import { UpdateHikeParty } from '../src/hikes/application/update-hike-party.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { createHiker, resetDatabase } from './integration/database.js';

// The hike leaves on 2 July 2031 at 07:30 and is expected back at 17:00, hut local time
// (Europe/Rome, summer time: UTC+2).
const HIKE: RegisterHikeData = {
  destination: 'Rifugio Quintino Sella',
  route: 'via the Chiaretto lake',
  passagePoints: ['Pian del Re', 'Viso Mozzo'],
  departureDate: '2031-07-02',
  departureTime: '07:30',
  returnDate: '2031-07-02',
  returnTime: '17:00',
};
// The same hike a week later: it does not overlap the first one.
const NEXT_WEEK: RegisterHikeData = {
  ...HIKE,
  departureDate: '2031-07-09',
  returnDate: '2031-07-09',
};
const REGISTERED_AT = new Date('2031-07-01T06:00:00.000Z'); // 08:00 the day before
const UNDER_WAY = new Date('2031-07-02T11:00:00.000Z'); // 13:00
const DEPARTURE = new Date('2031-07-02T05:30:00.000Z'); // 07:30, the planned departure

// A party of 5 (the hiker included) with only 3 members known (clarifications: not all members),
// each with first and last name, the phone only if known.
const PARTY = {
  partySize: 5,
  partyMembers: [
    { firstName: 'Marco', lastName: 'Bianchi', phone: '333 1234567' },
    { firstName: 'Giulia', lastName: 'Neri' },
    { firstName: 'Anna Maria', lastName: 'De Luca', phone: '+39 347 7654321' },
  ],
};
// The same members as stored and returned: a missing phone is null.
const STORED_MEMBERS = [
  { firstName: 'Marco', lastName: 'Bianchi', phone: '333 1234567' },
  { firstName: 'Giulia', lastName: 'Neri', phone: null },
  { firstName: 'Anna Maria', lastName: 'De Luca', phone: '+39 347 7654321' },
];
// One more member, without phone.
const LUCA = { firstName: 'Luca', lastName: 'Verdi' };

describe('Party members with PostgreSQL (integration) - MH-23', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const repo = new PrismaHikesRepository(context);
  const register = new RegisterHike(uow, repo, config);
  const updateParty = new UpdateHikeParty(uow, repo, config);
  const checkIn = new CheckInHike(uow, repo, config);
  // The RETURNED alert is raised by the check each test runs by hand, not at the completion.
  const noReturnedCheck = {
    executeReturned: () => Promise.resolve([]),
  } as unknown as CheckOverdueHikes;
  const complete = new CompleteHike(uow, repo, config, noReturnedCheck);
  const listMine = new ListMyHikes(repo);
  const listForStaff = new ListHikesForStaff(repo);

  const hikeCount = () => prisma.hike.count();
  const memberCount = () => prisma.hikePartyMember.count();
  // The rows of hike_party_members, by hike and position.
  const memberRows = () =>
    prisma.hikePartyMember.findMany({
      select: { hikeId: true, position: true, firstName: true, lastName: true, phone: true },
      orderBy: [{ hikeId: 'asc' }, { position: 'asc' }],
    });

  beforeEach(async () => {
    // Emptying the hikers empties their hikes and, in cascade, the party members.
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('party size (R1)', () => {
    it('stores the party size and returns it', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');

      const hike = await register.execute(userId, { ...HIKE, partySize: 4 }, REGISTERED_AT);

      expect(hike).toMatchObject({ partySize: 4, partyMembers: [] });
      const row = await prisma.hike.findUniqueOrThrow({ where: { id: hike.id } });
      expect(row.partySize).toBe(4);
      expect(await memberCount()).toBe(0);
    });

    it('stores no party when the hiker gives none, as in MH-20', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');

      const hike = await register.execute(userId, HIKE, REGISTERED_AT);

      expect(hike).toMatchObject({ partySize: null, partyMembers: [] });
      const row = await prisma.hike.findUniqueOrThrow({ where: { id: hike.id } });
      expect(row.partySize).toBeNull();
      expect(await memberCount()).toBe(0);
    });
  });

  describe('party members (R2)', () => {
    it('stores the members in the order given, each with the details given', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');

      const hike = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);

      expect(hike).toMatchObject({ partySize: 5, partyMembers: STORED_MEMBERS });
      expect(await memberRows()).toEqual(
        STORED_MEMBERS.map((member, position) => ({ hikeId: hike.id, position, ...member })),
      );
    });

    it('stores a whole party of 20: the hiker and 19 members', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const partyMembers = Array.from({ length: 19 }, (_, i) => ({
        firstName: `Member ${i + 1}`,
        lastName: 'Rossi',
      }));

      const hike = await register.execute(
        userId,
        { ...HIKE, partySize: 20, partyMembers },
        REGISTERED_AT,
      );

      expect(hike.partyMembers?.map((m) => m.firstName)).toEqual(
        partyMembers.map((m) => m.firstName),
      );
      expect(await memberCount()).toBe(19);
    });

    it('numbers the members of each hike on their own', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const first = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      const second = await register.execute(
        userId,
        { ...NEXT_WEEK, partyMembers: [LUCA] },
        REGISTERED_AT,
      );

      const rows = await memberRows();

      expect(rows.filter((r) => r.hikeId === first.id).map((r) => r.position)).toEqual([0, 1, 2]);
      expect(rows.filter((r) => r.hikeId === second.id)).toEqual([
        { hikeId: second.id, position: 0, ...LUCA, phone: null },
      ]);
    });
  });

  describe('what the hiker and the staff see (R3, R4)', () => {
    it('my hikes carry the party of each hike', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const withParty = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      const alone = await register.execute(userId, NEXT_WEEK, REGISTERED_AT);

      const mine = await listMine.execute(userId);

      // The latest departure first.
      expect(mine.map((h) => h.id)).toEqual([alone.id, withParty.id]);
      expect(mine[0]).toMatchObject({ partySize: null, partyMembers: [] });
      expect(mine[1]).toMatchObject({ partySize: 5, partyMembers: STORED_MEMBERS });
    });

    it('the staff list carries the party of each hike, with its hiker', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const marco = await createHiker(prisma, 'marco@example.test');
      const withParty = await register.execute(anna.userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      await register.execute(marco.userId, NEXT_WEEK, REGISTERED_AT);

      const hikes = await listForStaff.execute();

      const annas = hikes.find((h) => h.id === withParty.id);
      expect(annas).toMatchObject({
        partySize: 5,
        partyMembers: STORED_MEMBERS,
        hiker: { id: anna.hikerId, email: 'anna@example.test' },
      });
      const marcos = hikes.find((h) => h.hiker.id === marco.hikerId);
      expect(marcos).toMatchObject({ partySize: null, partyMembers: [] });
    });

    it('the check-in and the safe arrival return the hike with its party', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const hike = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);

      const checkedIn = await checkIn.execute(userId, 'HIKER', hike.id, UNDER_WAY);
      const completed = await complete.execute(userId, hike.id, UNDER_WAY);

      expect(checkedIn).toMatchObject({ partySize: 5, partyMembers: STORED_MEMBERS });
      expect(completed).toMatchObject({ partySize: 5, partyMembers: STORED_MEMBERS });
    });
  });

  describe('changing the party until the departure (R5)', () => {
    it('replaces the whole party: the old members go, the new ones are numbered from 0', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const hike = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);

      const changed = await updateParty.execute(
        userId,
        hike.id,
        { partySize: 2, partyMembers: [LUCA] },
        REGISTERED_AT,
      );

      expect(changed).toMatchObject({ partySize: 2, partyMembers: [{ ...LUCA, phone: null }] });
      expect(await memberRows()).toEqual([{ hikeId: hike.id, position: 0, ...LUCA, phone: null }]);
    });

    it('removes the party when it is sent without fields', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const hike = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);

      const changed = await updateParty.execute(userId, hike.id, {}, REGISTERED_AT);

      expect(changed).toMatchObject({ partySize: null, partyMembers: [] });
      expect(await memberCount()).toBe(0);
    });

    it('refuses a change from the planned departure on (422), changing nothing', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const hike = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      const before = await memberRows();

      await expect(
        updateParty.execute(userId, hike.id, { partySize: 2 }, DEPARTURE),
      ).rejects.toMatchObject({ code: 'UNPROCESSABLE' });

      expect((await prisma.hike.findUniqueOrThrow({ where: { id: hike.id } })).partySize).toBe(5);
      expect(await memberRows()).toEqual(before);
    });

    it('refuses a cancelled hike (409) and the hike of another hiker (404)', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const marco = await createHiker(prisma, 'marco@example.test');
      const annas = await register.execute(anna.userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      const cancelled = await register.execute(anna.userId, NEXT_WEEK, REGISTERED_AT);
      // Closed before its departure: cancelled (MH-22).
      await complete.execute(anna.userId, cancelled.id, REGISTERED_AT);

      await expect(
        updateParty.execute(anna.userId, cancelled.id, { partySize: 2 }, REGISTERED_AT),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(
        updateParty.execute(marco.userId, annas.id, { partySize: 2 }, REGISTERED_AT),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });

      expect(await memberRows()).toEqual(
        STORED_MEMBERS.map((member, position) => ({ hikeId: annas.id, position, ...member })),
      );
    });

    it('of two changes sent together, the party is one of the two, never a mix', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const hike = await register.execute(userId, HIKE, REGISTERED_AT);

      await Promise.all([
        updateParty.execute(userId, hike.id, PARTY, REGISTERED_AT),
        updateParty.execute(userId, hike.id, { partySize: 2, partyMembers: [LUCA] }, REGISTERED_AT),
      ]);

      const members = (await memberRows()).map(({ firstName, lastName, phone }) => ({
        firstName,
        lastName,
        phone,
      }));
      expect([STORED_MEMBERS, [{ ...LUCA, phone: null }]]).toContainEqual(members);
    });
  });

  describe('all or nothing', () => {
    // The API refuses an empty name with a 400 before the use case: here the database is the last
    // defence (CHECK on the names), and it must not leave the hike stored without its party.
    it('a member with an empty name stores neither the hike nor the other members', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');

      await expect(
        register.execute(
          userId,
          {
            ...HIKE,
            partySize: 3,
            partyMembers: [LUCA, { firstName: 'Giulia', lastName: '' }],
          },
          REGISTERED_AT,
        ),
      ).rejects.toThrow();

      expect(await hikeCount()).toBe(0);
      expect(await memberCount()).toBe(0);
    });

    it('an overlapping hike is refused with its party', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      await register.execute(userId, HIKE, REGISTERED_AT);

      await expect(
        register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT),
      ).rejects.toMatchObject({ code: 'CONFLICT' });

      expect(await hikeCount()).toBe(1);
      expect(await memberCount()).toBe(0);
    });
  });

  describe('database constraints', () => {
    // A hike row written directly, without the use case.
    const hikeRow = (hikerId: number, partySize: number | null) => ({
      hikerId,
      destination: 'Pian del Re',
      route: 'via the Po springs',
      departureAt: new Date('2031-07-02T10:00:00.000Z'),
      returnAt: new Date('2031-07-02T12:00:00.000Z'),
      partySize,
    });

    it.each([0, 21])('refuses a party size of %d (CHECK)', async (partySize) => {
      const { hikerId } = await createHiker(prisma, 'anna@example.test');

      await expect(prisma.hike.create({ data: hikeRow(hikerId, partySize) })).rejects.toThrow();
      expect(await hikeCount()).toBe(0);
    });

    it('refuses a member with an empty name (CHECK)', async () => {
      const { hikerId } = await createHiker(prisma, 'anna@example.test');
      const hike = await prisma.hike.create({ data: hikeRow(hikerId, null) });

      await expect(
        prisma.hikePartyMember.create({
          data: { hikeId: hike.id, position: 0, firstName: 'Marco', lastName: '' },
        }),
      ).rejects.toThrow();
    });

    it('refuses two members in the same position of a hike (unique)', async () => {
      const { hikerId } = await createHiker(prisma, 'anna@example.test');
      const hike = await prisma.hike.create({ data: hikeRow(hikerId, null) });
      await prisma.hikePartyMember.create({
        data: { hikeId: hike.id, position: 0, firstName: 'Marco', lastName: 'Bianchi' },
      });

      await expect(
        prisma.hikePartyMember.create({
          data: { hikeId: hike.id, position: 0, firstName: 'Giulia', lastName: 'Neri' },
        }),
      ).rejects.toThrow();
    });

    it('deletes the members together with their hike (ON DELETE CASCADE)', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const deleted = await register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT);
      const kept = await register.execute(
        userId,
        { ...NEXT_WEEK, partyMembers: [LUCA] },
        REGISTERED_AT,
      );

      await prisma.hike.delete({ where: { id: deleted.id } });

      expect((await memberRows()).map((r) => r.hikeId)).toEqual([kept.id]);
    });
  });

  describe('concurrency', () => {
    it('of two overlapping hikes sent together, only the stored one has members', async () => {
      const { userId } = await createHiker(prisma, 'anna@example.test');
      const otherParty = { partySize: 2, partyMembers: [LUCA] };

      const results = await Promise.allSettled([
        register.execute(userId, { ...HIKE, ...PARTY }, REGISTERED_AT),
        register.execute(userId, { ...HIKE, ...otherParty }, REGISTERED_AT),
      ]);

      const stored = results.filter((r) => r.status === 'fulfilled');
      const refused = results.filter((r) => r.status === 'rejected');
      expect(stored).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'CONFLICT' });

      const hike = (stored[0] as PromiseFulfilledResult<RegisteredHike>).value;
      const rows = await memberRows();
      expect(rows.every((r) => r.hikeId === hike.id)).toBe(true);
      expect(
        rows.map(({ firstName, lastName, phone }) => ({ firstName, lastName, phone })),
      ).toEqual(hike.partyMembers);
    });
  });
});
