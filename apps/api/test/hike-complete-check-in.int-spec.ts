import type { RegisterHikeData, Role } from '@mountain-hut/shared';
import { loadAppConfig } from '../src/config/app-config.js';
import { CheckInHike } from '../src/hikes/application/check-in-hike.js';
import { CheckOverdueHikes } from '../src/hikes/application/check-overdue-hikes.js';
import { CompleteHike } from '../src/hikes/application/complete-hike.js';
import { RegisterHike } from '../src/hikes/application/register-hike.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { createHiker, resetDatabase } from './integration/database.js';

// MH-21 + MH-22: a check-in and the closing of the same hike. The hike leaves on 2 July 2031 at
// 07:30 and is expected back at 17:00, hut local time (Europe/Rome, summer time: UTC+2).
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
const CHECK_IN = new Date('2031-07-02T06:00:00.000Z'); // 08:00
const BACK_EARLY = new Date('2031-07-02T11:00:00.000Z'); // 13:00, before the expected return
const AFTER_CLOSING = new Date('2031-07-02T11:30:00.000Z'); // 13:30, still before the return

describe('Check in and close the same hike with PostgreSQL (integration) - MH-21, MH-22', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const repo = new PrismaHikesRepository(context);
  const register = new RegisterHike(uow, repo, config);
  const checkIn = new CheckInHike(uow, repo, config);
  // The RETURNED alert is raised by the check each test runs by hand, not at the completion.
  const noReturnedCheck = {
    executeReturned: () => Promise.resolve([]),
  } as unknown as CheckOverdueHikes;
  const complete = new CompleteHike(uow, repo, config, noReturnedCheck);

  const rowOf = (id: number) => prisma.hike.findUniqueOrThrow({ where: { id } });

  // A registered hike of a new hiker.
  async function registered() {
    const { userId } = await createHiker(prisma, 'anna@example.test');
    const hike = await register.execute(userId, HIKE, REGISTERED_AT);
    return { userId, hikeId: hike.id };
  }

  // The staff check in any hike.
  async function staffUser() {
    const staff = await prisma.user.create({
      data: { email: 'employee@example.test', password: 'not-used', role: 'EMPLOYEE' },
    });
    return staff.id;
  }

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('keeps both times when a checked-in hike is completed', async () => {
    const { userId, hikeId } = await registered();
    await checkIn.execute(userId, 'HIKER', hikeId, CHECK_IN);

    const hike = await complete.execute(userId, hikeId, BACK_EARLY);

    expect(hike).toMatchObject({
      checkedInAt: '2031-07-02T06:00:00.000Z',
      completedAt: '2031-07-02T11:00:00.000Z',
      cancelled: false,
    });
    const row = await rowOf(hikeId);
    expect(row.checkedInAt).toEqual(CHECK_IN);
    expect(row.completedAt).toEqual(BACK_EARLY);
  });

  it.each<Role>(['HIKER', 'EMPLOYEE'])(
    'refuses the check-in of a cancelled hike by the %s and changes nothing',
    async (role) => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, BEFORE_DEPARTURE);
      const who = role === 'HIKER' ? userId : await staffUser();

      await expect(checkIn.execute(who, role, hikeId, CHECK_IN)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'This hike is already closed',
      });
      const row = await rowOf(hikeId);
      expect(row.checkedInAt).toBeNull();
      expect(row.cancelled).toBe(true);
    },
  );

  it.each<Role>(['HIKER', 'EMPLOYEE'])(
    'refuses the check-in of a hike completed early by the %s and changes nothing',
    async (role) => {
      const { userId, hikeId } = await registered();
      await complete.execute(userId, hikeId, BACK_EARLY);
      const who = role === 'HIKER' ? userId : await staffUser();

      await expect(checkIn.execute(who, role, hikeId, AFTER_CLOSING)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'This hike is already closed',
      });
      const row = await rowOf(hikeId);
      expect(row.checkedInAt).toBeNull();
      expect(row.completedAt).toEqual(BACK_EARLY);
    },
  );
});
