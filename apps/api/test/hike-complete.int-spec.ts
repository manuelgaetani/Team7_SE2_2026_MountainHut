import { MAX_DB_INT } from '@mountain-hut/shared';
import type { RegisterHikeData } from '@mountain-hut/shared';
import { loadAppConfig } from '../src/config/app-config.js';
import { CheckOverdueHikes } from '../src/hikes/application/check-overdue-hikes.js';
import { CompleteHike } from '../src/hikes/application/complete-hike.js';
import { ListHikesForStaff } from '../src/hikes/application/list-hikes-for-staff.js';
import { ListMyHikes } from '../src/hikes/application/list-my-hikes.js';
import { RegisterHike } from '../src/hikes/application/register-hike.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { createHiker, resetDatabase } from './integration/database.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
const REGISTERED_AT = new Date('2031-07-01T06:00:00.000Z'); // 08:00 the day before
const BEFORE_DEPARTURE = new Date('2031-07-01T18:00:00.000Z'); // 20:00 the day before
const UNDER_WAY = new Date('2031-07-02T11:00:00.000Z'); // 13:00
const LATE = new Date('2031-07-02T19:30:00.000Z'); // 21:30, after the expected return

describe('Complete a hike with PostgreSQL (integration) - MH-22', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const repo = new PrismaHikesRepository(context);
  const register = new RegisterHike(uow, repo, config);
  // The RETURNED alert is raised by the check each test runs by hand, not at the completion.
  const noReturnedCheck = {
    executeReturned: () => Promise.resolve([]),
  } as unknown as CheckOverdueHikes;
  const complete = new CompleteHike(uow, repo, config, noReturnedCheck);
  const listMine = new ListMyHikes(repo);
  const listForStaff = new ListHikesForStaff(repo);

  const rowOf = (id: number) => prisma.hike.findUniqueOrThrow({ where: { id } });

  // A registered hike of a new hiker.
  async function registered(email = 'anna@example.test') {
    const { userId, hikerId } = await createHiker(prisma, email);
    const hike = await register.execute(userId, HIKE, REGISTERED_AT);
    return { userId, hikerId, hikeId: hike.id };
  }

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('safe arrival (R3)', () => {
    it('stores the instant of the completion and returns the hike', async () => {
      const { userId, hikeId } = await registered();

      const hike = await complete.execute(userId, hikeId, UNDER_WAY);

      expect(hike).toMatchObject({
        id: hikeId,
        departureDate: '2031-07-02',
        departureTime: '07:30',
        completedAt: '2031-07-02T11:00:00.000Z',
        cancelled: false,
      });
      const row = await rowOf(hikeId);
      expect(row.completedAt).toEqual(UNDER_WAY);
      expect(row.cancelled).toBe(false);
    });

    it('completes a hike after its expected return', async () => {
      const { userId, hikeId } = await registered();
      await expect(complete.execute(userId, hikeId, LATE)).resolves.toMatchObject({
        cancelled: false,
      });
    });

    it('completes, not cancels, in the minute of the departure at the hut', async () => {
      const { userId, hikeId } = await registered();
      // 05:30:40 UTC is 07:30 in Rome.
      await complete.execute(userId, hikeId, new Date('2031-07-02T05:30:40.000Z'));
      expect((await rowOf(hikeId)).cancelled).toBe(false);
    });
  });

  describe('cancellation before the departure (R4)', () => {
    it('stores the hike as cancelled', async () => {
      const { userId, hikeId } = await registered();

      const hike = await complete.execute(userId, hikeId, BEFORE_DEPARTURE);

      expect(hike).toMatchObject({ completedAt: '2031-07-01T18:00:00.000Z', cancelled: true });
      expect((await rowOf(hikeId)).cancelled).toBe(true);
    });

    it('cancels one minute before the departure at the hut', async () => {
      const { userId, hikeId } = await registered();
      // 05:29 UTC is 07:29 in Rome.
      await complete.execute(userId, hikeId, new Date('2031-07-02T05:29:00.000Z'));
      expect((await rowOf(hikeId)).cancelled).toBe(true);
    });
  });

  describe('who can complete (R1, R2)', () => {
    it('refuses a user without a hiker profile and changes nothing', async () => {
      const { hikeId } = await registered();
      const staff = await prisma.user.create({
        data: { email: 'employee@example.test', password: 'not-used', role: 'EMPLOYEE' },
      });

      await expect(complete.execute(staff.id, hikeId, UNDER_WAY)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      expect((await rowOf(hikeId)).completedAt).toBeNull();
    });

    it("hides another hiker's hike as not found and changes nothing", async () => {
      const { hikeId } = await registered('anna@example.test');
      const marco = await createHiker(prisma, 'marco@example.test');

      await expect(complete.execute(marco.userId, hikeId, UNDER_WAY)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Hike not found',
      });
      expect((await rowOf(hikeId)).completedAt).toBeNull();
    });

    it.each([999, MAX_DB_INT, MAX_DB_INT + 1, 0])(
      'answers not found for the hike id %s',
      async (id) => {
        const { userId } = await registered();
        await expect(complete.execute(userId, id, UNDER_WAY)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      },
    );
  });

  describe('once only (R5)', () => {
    it('refuses a second completion and keeps the first instant', async () => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, UNDER_WAY);

      await expect(complete.execute(userId, hikeId, LATE)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'This hike is already marked as completed',
      });
      expect((await rowOf(hikeId)).completedAt).toEqual(UNDER_WAY);
    });

    it('refuses to complete a cancelled hike once it would have started', async () => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, BEFORE_DEPARTURE);

      await expect(complete.execute(userId, hikeId, UNDER_WAY)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'This hike is already cancelled',
      });
      const row = await rowOf(hikeId);
      expect(row.cancelled).toBe(true);
      expect(row.completedAt).toEqual(BEFORE_DEPARTURE);
    });
  });

  describe('registering again (R6)', () => {
    it('lets the hiker register the same period again once the hike is cancelled', async () => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, BEFORE_DEPARTURE);

      const again = await register.execute(userId, HIKE, BEFORE_DEPARTURE);

      expect(again.id).not.toBe(hikeId);
      expect(await prisma.hike.count()).toBe(2);
    });

    it('lets the hiker register a new hike in the rest of a period completed early', async () => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, UNDER_WAY);

      // 15:00–18:00 overlaps the expected return of 17:00, but the hike is over.
      const afternoon = { ...HIKE, departureTime: '15:00', returnTime: '18:00' };
      await expect(register.execute(userId, afternoon, UNDER_WAY)).resolves.toMatchObject({
        departureTime: '15:00',
      });
    });

    it('still refuses an overlap with a hike that is open', async () => {
      const { userId } = await registered();
      await expect(register.execute(userId, HIKE, BEFORE_DEPARTURE)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    });
  });

  describe('lists (R7)', () => {
    it('shows the completion in my hikes and in the hikes for the staff', async () => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, UNDER_WAY);

      const expected = { id: hikeId, completedAt: '2031-07-02T11:00:00.000Z', cancelled: false };
      expect(await listMine.execute(userId)).toEqual([expect.objectContaining(expected)]);
      expect(await listForStaff.execute()).toEqual([expect.objectContaining(expected)]);
    });

    it('shows an open hike with no completion', async () => {
      const { userId } = await registered();
      expect(await listMine.execute(userId)).toEqual([
        expect.objectContaining({ completedAt: null, cancelled: false }),
      ]);
    });
  });

  describe('database constraints', () => {
    it('refuses a cancelled hike without a completion instant (CHECK)', async () => {
      const { hikeId } = await registered();
      await expect(
        prisma.hike.update({ where: { id: hikeId }, data: { cancelled: true } }),
      ).rejects.toThrow();
      expect((await rowOf(hikeId)).cancelled).toBe(false);
    });

    it('stores a new hike as open', async () => {
      const { hikeId } = await registered();
      const row = await rowOf(hikeId);
      expect(row.completedAt).toBeNull();
      expect(row.cancelled).toBe(false);
    });
  });

  describe('concurrency (R8)', () => {
    it('of two completions sent together, one succeeds and one conflicts', async () => {
      const { userId, hikeId } = await registered();

      const results = await Promise.allSettled([
        complete.execute(userId, hikeId, UNDER_WAY),
        complete.execute(userId, hikeId, UNDER_WAY),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'CONFLICT' });
    });

    it('locks the hike: a second transaction waits until the first one ends', async () => {
      const { hikeId } = await registered();
      const log: string[] = [];
      let firstHasLock!: () => void;
      const firstLocked = new Promise<void>((resolve) => (firstHasLock = resolve));

      const first = uow.run(async () => {
        await repo.lockHike(hikeId);
        log.push('first locked');
        firstHasLock();
        await sleep(200);
        await repo.complete(hikeId, UNDER_WAY, false);
        log.push('first done');
      });
      const second = (async () => {
        await firstLocked;
        await uow.run(async () => {
          log.push('second waiting');
          const hike = await repo.lockHike(hikeId);
          log.push(`second locked, completed: ${hike?.completedAt !== null}`);
        });
      })();
      await Promise.all([first, second]);

      expect(log).toEqual([
        'first locked',
        'second waiting',
        'first done',
        'second locked, completed: true',
      ]);
    });
  });
});
