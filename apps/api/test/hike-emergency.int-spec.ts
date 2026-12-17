import { loadAppConfig } from '../src/config/app-config.js';
import { CheckOverdueHikes } from '../src/hikes/application/check-overdue-hikes.js';
import { CompleteHike } from '../src/hikes/application/complete-hike.js';
import { GetHikeEmergency } from '../src/hikes/application/get-hike-emergency.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { createHiker, resetDatabase } from './integration/database.js';

// MH-25: the warden reads the emergency details of an overdue hike. Here only what needs the real
// database: the hike read with its party and its hiker, the stored hut time turned into a real
// instant, the hikes closed by MH-22. Roles and HTTP statuses are in the E2E tests.

// The hike leaves on 15 January 2031 at 07:00 and is expected back at 15:00, hut wall clock,
// stored without time zone. The integration tests run with BOOKING_TIMEZONE=Europe/Rome (UTC+1
// in January).
const wallClock = (time: string) => new Date(`2031-01-15T${time}:00.000Z`);
// A real instant at a hut time, e.g. at('17:00') is 16:00 UTC.
const at = (time: string, day = '2031-01-15') => new Date(`${day}T${time}:00+01:00`);
const OVERDUE = at('17:00');

describe('Emergency details with PostgreSQL (integration) - MH-25', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const hikes = new PrismaHikesRepository(context);
  const emergency = new GetHikeEmergency(hikes, config);
  // The RETURNED alert is raised by the check each test runs by hand, not at the completion.
  const noReturnedCheck = {
    executeReturned: () => Promise.resolve([]),
  } as unknown as CheckOverdueHikes;
  const complete = new CompleteHike(uow, hikes, config, noReturnedCheck);

  // An open hike expected back at 15:00, hut time.
  const createHike = async (hikerId: number) =>
    (
      await prisma.hike.create({
        data: {
          hikerId,
          destination: 'Monte Vettore',
          route: 'From Forca di Presta',
          departureAt: wallClock('07:00'),
          returnAt: wallClock('15:00'),
        },
      })
    ).id;

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('the details read from the database (R4-R7)', () => {
    it('returns the route, the party in order and the hiker with contact and notes', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      await prisma.hiker.update({
        where: { id: anna.hikerId },
        data: { emergencyContact: 'Lucia Rossi, 3477654321', notes: 'Asthma, carries an inhaler' },
      });
      const hike = await prisma.hike.create({
        data: {
          hikerId: anna.hikerId,
          destination: 'Monte Vettore',
          route: 'From Forca di Presta',
          passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
          departureAt: wallClock('07:00'),
          returnAt: wallClock('15:00'),
          checkedInAt: at('07:05'),
          partySize: 3,
          // Written in reverse: they must come back in the order of position.
          partyMembers: {
            create: [
              { position: 1, firstName: 'Gina', lastName: 'Russo', phone: null },
              { position: 0, firstName: 'Luca', lastName: 'Verdi', phone: '3470001111' },
            ],
          },
        },
      });

      expect(await emergency.execute(hike.id, OVERDUE)).toEqual({
        id: hike.id,
        destination: 'Monte Vettore',
        route: 'From Forca di Presta',
        passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
        departureDate: '2031-01-15',
        departureTime: '07:00',
        returnDate: '2031-01-15',
        returnTime: '15:00',
        predefinedHikeId: null,
        checkedInAt: '2031-01-15T06:05:00.000Z',
        completedAt: null,
        cancelled: false,
        partySize: 3,
        partyMembers: [
          { firstName: 'Luca', lastName: 'Verdi', phone: '3470001111' },
          { firstName: 'Gina', lastName: 'Russo', phone: null },
        ],
        hiker: {
          id: anna.hikerId,
          fullName: 'Test',
          email: 'anna@example.test',
          phone: '3331234567',
          emergencyContact: 'Lucia Rossi, 3477654321',
          notes: 'Asthma, carries an inhaler',
        },
        // 15:00 in Rome in January is 14:00 UTC.
        expectedReturnAt: '2031-01-15T14:00:00.000Z',
      });
    });

    it('returns a hiker without account (MH-07) with no email, and no party', async () => {
      const temporary = await prisma.hiker.create({ data: { fullName: 'Paolo Neri' } });
      const hikeId = await createHike(temporary.id);

      const details = await emergency.execute(hikeId, OVERDUE);

      expect(details.hiker).toEqual({
        id: temporary.id,
        fullName: 'Paolo Neri',
        email: null,
        phone: null,
        emergencyContact: null,
        notes: null,
      });
      expect(details.partySize).toBeNull();
      expect(details.partyMembers).toEqual([]);
    });

    it.each([999_999, 2_147_483_648])(
      'answers 404 for the hike %i that does not exist',
      async (id) => {
        await expect(emergency.execute(id, OVERDUE)).rejects.toMatchObject({
          code: 'NOT_FOUND',
          message: 'Hike not found',
        });
      },
    );
  });

  it('opens the details 2 hours after the return in hut time, with no upper limit (R2)', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const hikeId = await createHike(anna.hikerId);

    await expect(emergency.execute(hikeId, at('16:59'))).rejects.toMatchObject({
      code: 'UNPROCESSABLE',
      message:
        'This hike is not overdue: its emergency details are available 2 hours after the expected return',
    });
    expect((await emergency.execute(hikeId, at('17:00'))).id).toBe(hikeId);
    expect((await emergency.execute(hikeId, at('17:00', '2031-01-18'))).id).toBe(hikeId);
  });

  describe('hikes closed by the hiker (R3)', () => {
    it('refuses a hike the hiker marked as completed', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const hikeId = await createHike(anna.hikerId);
      await complete.execute(anna.userId, hikeId, at('18:00'));

      await expect(emergency.execute(hikeId, at('19:00'))).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'The hiker has marked this hike as completed: it is not an emergency any more',
      });
    });

    it('refuses a hike closed before its departure, as cancelled', async () => {
      const anna = await createHiker(prisma, 'anna@example.test');
      const hikeId = await createHike(anna.hikerId);
      await complete.execute(anna.userId, hikeId, at('06:00'));

      await expect(emergency.execute(hikeId, OVERDUE)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'This hike was cancelled: it is not an emergency',
      });
    });
  });
});
