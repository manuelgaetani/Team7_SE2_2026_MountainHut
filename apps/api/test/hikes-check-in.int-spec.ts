import { MAX_DB_INT } from '@mountain-hut/shared';
import type { RegisterHikeData } from '@mountain-hut/shared';
import { loadAppConfig } from '../src/config/app-config.js';
import { CheckInHike } from '../src/hikes/application/check-in-hike.js';
import { ListHikesForStaff } from '../src/hikes/application/list-hikes-for-staff.js';
import { RegisterHike } from '../src/hikes/application/register-hike.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { createHiker, resetDatabase } from './integration/database.js';

// MH-21 — View active hikes, with PostgreSQL. A hike has started at its planned departure (course
// issue #53); the hiker (own hike) or the staff (any hike) check it in from the departure until
// the expected return, excluded, read in the hut's local time. The staff see the check-in time in
// their list of hikes, so they know who is out and who has not confirmed the departure.

// Registered at 08:00 on 1 July at the hut (Europe/Rome, summer time: UTC+2).
const REGISTERED_AT = new Date('2031-07-01T06:00:00.000Z');

// Leaves on 2 July at 07:30 and is back at 17:00, hut time: 05:30 and 15:00 UTC.
const SUMMER_HIKE: RegisterHikeData = {
  destination: 'Rifugio Zilioli',
  route: 'From Forca di Presta',
  passagePoints: ['Sella delle Ciaule'],
  departureDate: '2031-07-02',
  departureTime: '07:30',
  returnDate: '2031-07-02',
  returnTime: '17:00',
};
const SUMMER_DEPARTURE = new Date('2031-07-02T05:30:00.000Z');
const SUMMER_RETURN = new Date('2031-07-02T15:00:00.000Z');

// Leaves on 2 December at 08:00 and is back at 12:00, hut time (UTC+1): 07:00 and 11:00 UTC.
const WINTER_HIKE: RegisterHikeData = {
  ...SUMMER_HIKE,
  departureDate: '2031-12-02',
  departureTime: '08:00',
  returnDate: '2031-12-02',
  returnTime: '12:00',
};
const WINTER_DEPARTURE = new Date('2031-12-02T07:00:00.000Z');
const WINTER_RETURN = new Date('2031-12-02T11:00:00.000Z');

const MINUTE = 60_000;
const plus = (instant: Date, ms: number) => new Date(instant.getTime() + ms);

const NOT_STARTED = { code: 'CONFLICT', message: 'The hike has not started yet' };
const ALREADY_OVER = { code: 'CONFLICT', message: 'The hike is already over' };
const NOT_FOUND = { code: 'NOT_FOUND', message: 'Hike not found' };
const NOT_YOURS = { code: 'FORBIDDEN', message: 'You can check in only your own hikes' };

describe('Hike check-in with PostgreSQL (integration) - MH-21', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const repo = new PrismaHikesRepository(context);
  const register = new RegisterHike(uow, repo, config);
  const checkIn = new CheckInHike(uow, repo, config);
  const listForStaff = new ListHikesForStaff(repo);

  // A staff account: no hiker profile.
  const createStaff = async (email: string, role: 'EMPLOYEE' | 'WARDEN') =>
    (await prisma.user.create({ data: { email, password: 'not-used', role } })).id;

  // The hike of a new hiker with an account, registered the day before.
  const hikeOf = async (email: string, data: RegisterHikeData = SUMMER_HIKE) => {
    const hiker = await createHiker(prisma, email);
    const hike = await register.execute(hiker.userId, data, REGISTERED_AT);
    return { ...hiker, hikeId: hike.id };
  };

  const storedCheckIn = async (hikeId: number) =>
    (await prisma.hike.findUniqueOrThrow({ where: { id: hikeId } })).checkedInAt;

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Black box: through the use cases, as the endpoints call them, judged on what they answer and
  // what the staff then see.
  describe('black box', () => {
    describe('who can check in', () => {
      it('lets the hiker check in their own hike, and stores the time', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');

        const hike = await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        expect(hike).toMatchObject({
          id: hikeId,
          destination: 'Rifugio Zilioli',
          route: 'From Forca di Presta',
          passagePoints: ['Sella delle Ciaule'],
          departureDate: '2031-07-02',
          departureTime: '07:30',
          returnDate: '2031-07-02',
          returnTime: '17:00',
          predefinedHikeId: null,
          checkedInAt: SUMMER_DEPARTURE.toISOString(),
        });
        expect(await storedCheckIn(hikeId)).toEqual(SUMMER_DEPARTURE);
      });

      it.each<['EMPLOYEE' | 'WARDEN']>([['EMPLOYEE'], ['WARDEN']])(
        'lets the %s check in the hike of any hiker',
        async (role) => {
          const { hikeId } = await hikeOf('anna@example.test');
          const staffId = await createStaff('staff@example.test', role);

          const hike = await checkIn.execute(staffId, role, hikeId, SUMMER_DEPARTURE);

          expect(hike.checkedInAt).toBe(SUMMER_DEPARTURE.toISOString());
          expect(await storedCheckIn(hikeId)).toEqual(SUMMER_DEPARTURE);
        },
      );

      it('lets the staff check in the hike of a hiker without an account (MH-07)', async () => {
        const hiker = await prisma.hiker.create({
          data: { fullName: 'Luca Verdi', phone: null, emergencyContact: 'Sara Verdi' },
        });
        const hike = await repo.create({
          hikerId: hiker.id,
          predefinedHikeId: null,
          destination: 'Monte Vettore',
          route: 'via the Pilato lakes',
          passagePoints: [],
          departureAt: '2031-07-02T07:30',
          returnAt: '2031-07-02T17:00',
        });
        const staffId = await createStaff('staff@example.test', 'EMPLOYEE');

        const checked = await checkIn.execute(staffId, 'EMPLOYEE', hike.id, SUMMER_DEPARTURE);

        expect(checked.checkedInAt).toBe(SUMMER_DEPARTURE.toISOString());
      });

      it('refuses a hiker who checks in the hike of another hiker, and stores nothing', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        const other = await createHiker(prisma, 'marco@example.test');

        await expect(
          checkIn.execute(other.userId, 'HIKER', hikeId, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_YOURS);
        expect(await storedCheckIn(hikeId)).toBeNull();
      });

      it('refuses the hiker role for an account without a hiker profile', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        const staffId = await createStaff('staff@example.test', 'EMPLOYEE');

        await expect(
          checkIn.execute(staffId, 'HIKER', hikeId, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_YOURS);
        expect(await storedCheckIn(hikeId)).toBeNull();
      });

      it.each([[999], [MAX_DB_INT], [MAX_DB_INT + 1], [0], [-1]])(
        'answers 404 for the hike %d that does not exist',
        async (hikeId) => {
          const staffId = await createStaff('staff@example.test', 'WARDEN');
          await expect(
            checkIn.execute(staffId, 'WARDEN', hikeId, SUMMER_DEPARTURE),
          ).rejects.toMatchObject(NOT_FOUND);
        },
      );

      it('tells a hiker that a hike which does not exist is not found, before checking the owner', async () => {
        const hiker = await createHiker(prisma, 'anna@example.test');
        await expect(
          checkIn.execute(hiker.userId, 'HIKER', 999, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_FOUND);
      });
    });

    describe('when (hut time, departure included, return excluded)', () => {
      const cases: [string, RegisterHikeData, Date, Date][] = [
        ['in summer (UTC+2)', SUMMER_HIKE, SUMMER_DEPARTURE, SUMMER_RETURN],
        ['in winter (UTC+1)', WINTER_HIKE, WINTER_DEPARTURE, WINTER_RETURN],
      ];

      it.each(cases)('accepts the check-in exactly at the departure, %s', async (_s, data, dep) => {
        const { userId, hikeId } = await hikeOf('anna@example.test', data);
        const hike = await checkIn.execute(userId, 'HIKER', hikeId, dep);
        expect(hike.checkedInAt).toBe(dep.toISOString());
      });

      it.each(cases)('refuses it one minute before the departure, %s', async (_s, data, dep) => {
        const { userId, hikeId } = await hikeOf('anna@example.test', data);
        await expect(
          checkIn.execute(userId, 'HIKER', hikeId, plus(dep, -MINUTE)),
        ).rejects.toMatchObject(NOT_STARTED);
        expect(await storedCheckIn(hikeId)).toBeNull();
      });

      it.each(cases)(
        'accepts it one minute before the expected return, %s',
        async (_s, data, _dep, ret) => {
          const { userId, hikeId } = await hikeOf('anna@example.test', data);
          const at = plus(ret, -MINUTE);
          expect((await checkIn.execute(userId, 'HIKER', hikeId, at)).checkedInAt).toBe(
            at.toISOString(),
          );
        },
      );

      it.each(cases)(
        'refuses it at the expected return and after, %s',
        async (_s, data, _dep, ret) => {
          const { userId, hikeId } = await hikeOf('anna@example.test', data);
          await expect(checkIn.execute(userId, 'HIKER', hikeId, ret)).rejects.toMatchObject(
            ALREADY_OVER,
          );
          await expect(
            checkIn.execute(userId, 'HIKER', hikeId, plus(ret, 24 * 60 * MINUTE)),
          ).rejects.toMatchObject(ALREADY_OVER);
          expect(await storedCheckIn(hikeId)).toBeNull();
        },
      );

      it('applies the same limits to the staff', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        const staffId = await createStaff('staff@example.test', 'EMPLOYEE');
        await expect(
          checkIn.execute(staffId, 'EMPLOYEE', hikeId, plus(SUMMER_DEPARTURE, -MINUTE)),
        ).rejects.toMatchObject(NOT_STARTED);
        await expect(
          checkIn.execute(staffId, 'EMPLOYEE', hikeId, SUMMER_RETURN),
        ).rejects.toMatchObject(ALREADY_OVER);
      });

      it('accepts the check-in during the night of a hike over several days', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test', {
          ...SUMMER_HIKE,
          returnDate: '2031-07-03',
          returnTime: '12:00',
        });
        // 02:00 on 3 July at the hut.
        const night = new Date('2031-07-03T00:00:00.000Z');
        expect((await checkIn.execute(userId, 'HIKER', hikeId, night)).checkedInAt).toBe(
          night.toISOString(),
        );
      });
    });

    describe('a hike already checked in', () => {
      it('keeps the time of the first check-in when the hiker checks in again', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        const again = await checkIn.execute(
          userId,
          'HIKER',
          hikeId,
          plus(SUMMER_DEPARTURE, MINUTE),
        );

        expect(again.checkedInAt).toBe(SUMMER_DEPARTURE.toISOString());
        expect(await storedCheckIn(hikeId)).toEqual(SUMMER_DEPARTURE);
      });

      it('keeps the hiker time when the staff check in afterwards', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const staffId = await createStaff('staff@example.test', 'WARDEN');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        const byStaff = await checkIn.execute(
          staffId,
          'WARDEN',
          hikeId,
          plus(SUMMER_DEPARTURE, 10 * MINUTE),
        );

        expect(byStaff.checkedInAt).toBe(SUMMER_DEPARTURE.toISOString());
      });

      it('answers with the stored time even after the expected return, without a conflict', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        const later = await checkIn.execute(userId, 'HIKER', hikeId, plus(SUMMER_RETURN, MINUTE));

        expect(later.checkedInAt).toBe(SUMMER_DEPARTURE.toISOString());
      });

      it('still refuses another hiker on a hike already checked in', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const other = await createHiker(prisma, 'marco@example.test');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        await expect(
          checkIn.execute(other.userId, 'HIKER', hikeId, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_YOURS);
      });
    });

    describe('what the staff see', () => {
      it('shows the check-in time of each hike, null while nobody checked in', async () => {
        const anna = await hikeOf('anna@example.test');
        const marco = await hikeOf('marco@example.test', {
          ...SUMMER_HIKE,
          departureTime: '08:00',
        });
        await checkIn.execute(anna.userId, 'HIKER', anna.hikeId, SUMMER_DEPARTURE);

        const hikes = await listForStaff.execute();

        // The latest departure first (MH-20).
        expect(hikes.map((h) => [h.id, h.checkedInAt, h.hiker.email])).toEqual([
          [marco.hikeId, null, 'marco@example.test'],
          [anna.hikeId, SUMMER_DEPARTURE.toISOString(), 'anna@example.test'],
        ]);
      });

      it('shows a refused check-in as no check-in', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        await expect(
          checkIn.execute(userId, 'HIKER', hikeId, plus(SUMMER_DEPARTURE, -MINUTE)),
        ).rejects.toMatchObject(NOT_STARTED);

        const [hike] = await listForStaff.execute();

        expect(hike).toMatchObject({ id: hikeId, checkedInAt: null });
      });
    });
  });

  // White box: the repository, the column and the transaction behind the use case.
  describe('white box', () => {
    describe('repository', () => {
      it('markCheckedIn writes the time only while the hike has none', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        await repo.markCheckedIn(hikeId, SUMMER_DEPARTURE);
        await repo.markCheckedIn(hikeId, plus(SUMMER_DEPARTURE, MINUTE));

        expect((await repo.findById(hikeId))?.checkedInAt).toEqual(SUMMER_DEPARTURE);
      });

      it('markCheckedIn changes only the hike asked', async () => {
        const anna = await hikeOf('anna@example.test');
        const marco = await hikeOf('marco@example.test');

        await repo.markCheckedIn(anna.hikeId, SUMMER_DEPARTURE);

        expect(await storedCheckIn(marco.hikeId)).toBeNull();
      });

      it('markCheckedIn on a hike that does not exist changes nothing and does not fail', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        await expect(repo.markCheckedIn(hikeId + 1, SUMMER_DEPARTURE)).resolves.toBeUndefined();
        expect(await prisma.hike.count({ where: { checkedInAt: { not: null } } })).toBe(0);
      });

      it('findById reads the hike with its local moments and its check-in', async () => {
        const { hikerId, hikeId } = await hikeOf('anna@example.test');
        await repo.markCheckedIn(hikeId, SUMMER_DEPARTURE);

        expect(await repo.findById(hikeId)).toMatchObject({
          id: hikeId,
          hikerId,
          predefinedHikeId: null,
          destination: 'Rifugio Zilioli',
          route: 'From Forca di Presta',
          passagePoints: ['Sella delle Ciaule'],
          departureAt: '2031-07-02T07:30',
          returnAt: '2031-07-02T17:00',
          checkedInAt: SUMMER_DEPARTURE,
        });
      });

      it.each([[0], [-1], [1.5], [MAX_DB_INT + 1]])(
        'findById gives null for the id %d without failing',
        async (id) => {
          await expect(repo.findById(id)).resolves.toBeNull();
        },
      );
    });

    describe('the checked_in_at column', () => {
      it('is a nullable TIMESTAMPTZ with millisecond precision', async () => {
        const [column] = await prisma.$queryRaw<
          { data_type: string; is_nullable: string; datetime_precision: number }[]
        >`SELECT data_type, is_nullable, datetime_precision
          FROM information_schema.columns
          WHERE table_name = 'hikes' AND column_name = 'checked_in_at'`;
        expect(column).toEqual({
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
          datetime_precision: 3,
        });
      });

      it('keeps the exact instant, milliseconds included', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const at = new Date('2031-07-02T05:30:12.345Z');

        const hike = await checkIn.execute(userId, 'HIKER', hikeId, at);

        expect(hike.checkedInAt).toBe('2031-07-02T05:30:12.345Z');
        expect(await storedCheckIn(hikeId)).toEqual(at);
      });

      it('stores the instant, not the hut wall clock: UTC in the database', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        const [row] = await prisma.$queryRaw<{ utc: string }[]>`
          SELECT to_char(checked_in_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS utc
          FROM hikes WHERE id = ${hikeId}`;
        expect(row?.utc).toBe('2031-07-02T05:30');
      });
    });

    describe('the time of the hut', () => {
      it('compares whole minutes: the last millisecond before the departure minute is refused', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        await expect(
          checkIn.execute(userId, 'HIKER', hikeId, plus(SUMMER_DEPARTURE, -1)),
        ).rejects.toMatchObject(NOT_STARTED);
      });

      it('compares whole minutes: the last millisecond of the minute before the return is accepted', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const at = plus(SUMMER_RETURN, -1);
        expect((await checkIn.execute(userId, 'HIKER', hikeId, at)).checkedInAt).toBe(
          at.toISOString(),
        );
      });

      it('reads now in the configured zone of the hut, not in UTC', async () => {
        const newYork = loadAppConfig({
          ...process.env,
          JWT_SECRET: 'int-test-secret',
          BOOKING_TIMEZONE: 'America/New_York',
        });
        const checkInNewYork = new CheckInHike(uow, repo, newYork);
        const { userId, hikeId } = await hikeOf('anna@example.test');

        // 07:30 in Rome is 01:30 in New York: not started there.
        await expect(
          checkInNewYork.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_STARTED);
        // 07:30 in New York (UTC-4 in summer) is 11:30 UTC.
        const newYorkDeparture = new Date('2031-07-02T11:30:00.000Z');
        expect(
          (await checkInNewYork.execute(userId, 'HIKER', hikeId, newYorkDeparture)).checkedInAt,
        ).toBe(newYorkDeparture.toISOString());
      });
    });

    describe('transactions and concurrency', () => {
      it('of two check-ins sent together, both answer with the one time that is stored', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const staffId = await createStaff('staff@example.test', 'EMPLOYEE');
        const first = SUMMER_DEPARTURE;
        const second = plus(SUMMER_DEPARTURE, MINUTE);

        const [byHiker, byStaff] = await Promise.all([
          checkIn.execute(userId, 'HIKER', hikeId, first),
          checkIn.execute(staffId, 'EMPLOYEE', hikeId, second),
        ]);

        const stored = await storedCheckIn(hikeId);
        expect([first, second]).toContainEqual(stored);
        expect(byHiker.checkedInAt).toBe(stored?.toISOString());
        expect(byStaff.checkedInAt).toBe(stored?.toISOString());
      });

      it('of many check-ins sent together, one time is stored and every answer has it', async () => {
        const { userId, hikeId } = await hikeOf('anna@example.test');
        const times = Array.from({ length: 6 }, (_, i) => plus(SUMMER_DEPARTURE, i * MINUTE));

        const answers = await Promise.all(
          times.map((at) => checkIn.execute(userId, 'HIKER', hikeId, at)),
        );

        const stored = (await storedCheckIn(hikeId))?.toISOString();
        expect(times.map((t) => t.toISOString())).toContain(stored);
        expect(new Set(answers.map((a) => a.checkedInAt))).toEqual(new Set([stored]));
      });

      it('rolls the check-in back when the unit of work fails after writing it', async () => {
        const { hikeId } = await hikeOf('anna@example.test');

        await expect(
          uow.run(async () => {
            await repo.markCheckedIn(hikeId, SUMMER_DEPARTURE);
            throw new Error('fails after the write');
          }),
        ).rejects.toThrow('fails after the write');

        expect(await storedCheckIn(hikeId)).toBeNull();
      });

      it('sees its own write inside the unit of work before the commit', async () => {
        const { hikeId } = await hikeOf('anna@example.test');

        const inside = await uow.run(async () => {
          await repo.markCheckedIn(hikeId, SUMMER_DEPARTURE);
          return (await repo.findById(hikeId))?.checkedInAt;
        });

        expect(inside).toEqual(SUMMER_DEPARTURE);
      });
    });

    describe('database constraints', () => {
      it('deletes the hikes and their check-in together with their hiker (ON DELETE CASCADE)', async () => {
        const { userId, hikerId, hikeId } = await hikeOf('anna@example.test');
        await checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE);

        await prisma.hiker.delete({ where: { id: hikerId } });

        expect(await prisma.hike.count()).toBe(0);
        await expect(
          checkIn.execute(userId, 'HIKER', hikeId, SUMMER_DEPARTURE),
        ).rejects.toMatchObject(NOT_FOUND);
      });

      it('lets a hike exist without a check-in (the column has no default)', async () => {
        const { hikeId } = await hikeOf('anna@example.test');
        expect(await storedCheckIn(hikeId)).toBeNull();
      });
    });
  });
});
