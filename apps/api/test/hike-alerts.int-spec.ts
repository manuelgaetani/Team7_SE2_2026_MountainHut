import { loadAppConfig } from '../src/config/app-config.js';
import { CheckOverdueHikes } from '../src/hikes/application/check-overdue-hikes.js';
import { CompleteHike } from '../src/hikes/application/complete-hike.js';
import { DismissHikeAlert } from '../src/hikes/application/dismiss-hike-alert.js';
import { ListHikeAlerts } from '../src/hikes/application/list-hike-alerts.js';
import { PrismaHikeAlertsRepository } from '../src/hikes/infrastructure/prisma-hike-alerts.repository.js';
import { PrismaHikesRepository } from '../src/hikes/infrastructure/prisma-hikes.repository.js';
import { PrismaUnitOfWork } from '../src/infrastructure/prisma/prisma-unit-of-work.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { TransactionContext } from '../src/infrastructure/prisma/transaction-context.js';
import { HikeAlertAdapter } from '../src/notifications/infrastructure/hike-alert.adapter.js';
import { Mailer } from '../src/notifications/mailer.js';
import type { MailMessage } from '../src/notifications/mailer.js';
import { NotificationService } from '../src/notifications/notification.service.js';
import { createHiker, resetDatabase } from './integration/database.js';

// MH-24: every minute the check raises an OVERDUE alert for each open hike 2, 3, 4, 5 and 6 hours
// after its expected return, and a RETURNED alert when an alerted hike is completed; each alert
// is emailed to the staff and shown to them as a pop-up. Here only what needs the real database:
// the rows of hike_alerts, the emails recorded, the locks and keys, the hut time.

// Keeps the emails instead of sending them.
class FakeMailer extends Mailer {
  sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

// The hike leaves on 2 July 2031 at 07:00 and is expected back at 18:00, hut wall clock, stored
// without time zone. The integration tests run with BOOKING_TIMEZONE=Europe/Rome (UTC+2 in July).
const wallClock = (time: string) => new Date(`2031-07-02T${time}:00.000Z`);
// A real instant at a hut time, e.g. at('20:00') is 18:00 UTC.
const at = (time: string, day = '2031-07-02') => new Date(`${day}T${time}:00+02:00`);

describe('Overdue hikers with PostgreSQL (integration) - MH-24', () => {
  const config = loadAppConfig({ ...process.env, JWT_SECRET: 'int-test-secret' });
  const prisma = new PrismaService(config);
  const context = new TransactionContext(prisma);
  const uow = new PrismaUnitOfWork(prisma, context);
  const hikes = new PrismaHikesRepository(context);
  const alerts = new PrismaHikeAlertsRepository(context);
  const mailer = new FakeMailer();
  const notifier = new HikeAlertAdapter(context, new NotificationService(mailer, prisma), config);
  const check = new CheckOverdueHikes(uow, hikes, alerts, notifier, config);
  // The RETURNED alert is raised by the check each test runs by hand, not at the completion.
  const noReturnedCheck = {
    executeReturned: () => Promise.resolve([]),
  } as unknown as CheckOverdueHikes;
  const complete = new CompleteHike(uow, hikes, config, noReturnedCheck);
  const list = new ListHikeAlerts(alerts);
  const dismiss = new DismissHikeAlert(alerts);

  const staff = async (email: string, role: 'EMPLOYEE' | 'WARDEN' = 'EMPLOYEE') =>
    (await prisma.user.create({ data: { email, password: 'not-used', role } })).id;
  // An open hike expected back at the given hut time.
  const hikeBackAt = async (hikerId: number, time = '18:00') =>
    (
      await prisma.hike.create({
        data: {
          hikerId,
          destination: 'Monte Vettore',
          route: 'via the Pilato lake',
          departureAt: wallClock('07:00'),
          returnAt: wallClock(time),
        },
      })
    ).id;
  const alertRows = () =>
    prisma.hikeAlert.findMany({
      select: { hikeId: true, kind: true, hoursOverdue: true, skipped: true },
      orderBy: { id: 'asc' },
    });

  beforeEach(async () => {
    await resetDatabase(prisma);
    mailer.sent = [];
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('overdue alerts (R2, R6)', () => {
    it('raises the first alert 2 hours after the return in hut time, emailed to every staff member', async () => {
      const elena = await staff('elena@example.test');
      const walter = await staff('walter@example.test', 'WARDEN');
      const anna = await createHiker(prisma, 'anna@example.test');
      const hikeId = await hikeBackAt(anna.hikerId);

      expect(await check.execute(at('19:59'))).toEqual({ overdueAlerts: [], returnedAlerts: [] });
      const { overdueAlerts } = await check.execute(at('20:00'));

      expect(await alertRows()).toEqual([
        { hikeId, kind: 'OVERDUE', hoursOverdue: 2, skipped: false },
      ]);
      // The staff only: the hiker gets nothing.
      expect(mailer.sent.map((m) => m.to).sort()).toEqual([
        'elena@example.test',
        'walter@example.test',
      ]);
      expect(
        await prisma.notification.findMany({
          select: { type: true, status: true, userId: true, hikeAlertId: true },
          orderBy: { userId: 'asc' },
        }),
      ).toEqual([
        { type: 'HIKE_OVERDUE', status: 'SENT', userId: elena, hikeAlertId: overdueAlerts[0] },
        { type: 'HIKE_OVERDUE', status: 'SENT', userId: walter, hikeAlertId: overdueAlerts[0] },
      ]);
    });

    it('raises one alert per hour, never twice the same hour', async () => {
      await staff('elena@example.test');
      const anna = await createHiker(prisma, 'anna@example.test');
      await hikeBackAt(anna.hikerId);

      for (const time of ['20:00', '20:30', '21:00', '21:59']) await check.execute(at(time));

      expect((await alertRows()).map((a) => a.hoursOverdue)).toEqual([2, 3]);
      expect(mailer.sent).toHaveLength(2);
    });
  });

  describe('hikes that get no alert (R3, R5)', () => {
    it('raises nothing for a completed or a cancelled hike', async () => {
      await staff('elena@example.test');
      const anna = await createHiker(prisma, 'anna@example.test');
      const completed = await hikeBackAt(anna.hikerId);
      const cancelled = await hikeBackAt(anna.hikerId, '18:30');
      await complete.execute(anna.userId, completed, at('17:00'));
      // Closed before its departure: cancelled (MH-22).
      await complete.execute(anna.userId, cancelled, at('06:00'));

      await check.execute(at('21:00'));

      expect(await alertRows()).toEqual([]);
      expect(mailer.sent).toEqual([]);
    });

    it('raises nothing for a hike expected back 24 hours ago', async () => {
      await staff('elena@example.test');
      const anna = await createHiker(prisma, 'anna@example.test');
      await hikeBackAt(anna.hikerId);

      await check.execute(at('18:00', '2031-07-03'));

      expect(await alertRows()).toEqual([]);
    });
  });

  it('after a stop raises only the current hour, the missed ones recorded as skipped (R4)', async () => {
    const elena = await staff('elena@example.test');
    const anna = await createHiker(prisma, 'anna@example.test');
    await hikeBackAt(anna.hikerId);

    await check.execute(at('20:00'));
    // The server is down from 20:30 to 23:10.
    await check.execute(at('23:10'));

    expect((await alertRows()).map((a) => [a.hoursOverdue, a.skipped])).toEqual([
      [2, false],
      [3, true],
      [4, true],
      [5, false],
    ]);
    expect(mailer.sent).toHaveLength(2);
    // The skipped hours are no pop-ups either.
    expect((await list.execute(elena)).map((a) => a.hoursOverdue)).toEqual([5, 2]);
  });

  it('a hike completed after an alert gets one RETURNED alert, and its late pop-ups go (R8)', async () => {
    const elena = await staff('elena@example.test');
    const anna = await createHiker(prisma, 'anna@example.test');
    const late = await hikeBackAt(anna.hikerId);
    // Completed before any alert: no RETURNED alert.
    const onTime = await hikeBackAt(anna.hikerId, '19:00');
    await complete.execute(anna.userId, onTime, at('19:30'));

    await check.execute(at('20:00'));
    await complete.execute(anna.userId, late, at('20:15'));
    const { returnedAlerts } = await check.execute(at('20:16'));
    await check.execute(at('20:17'));

    expect(returnedAlerts).toHaveLength(1);
    expect(await alertRows()).toEqual([
      { hikeId: late, kind: 'OVERDUE', hoursOverdue: 2, skipped: false },
      { hikeId: late, kind: 'RETURNED', hoursOverdue: null, skipped: false },
    ]);
    expect(await list.execute(elena)).toEqual([
      expect.objectContaining({ id: returnedAlerts[0], kind: 'RETURNED' }),
    ]);
    expect(
      await prisma.notification.findMany({ select: { type: true }, orderBy: { id: 'asc' } }),
    ).toEqual([{ type: 'HIKE_OVERDUE' }, { type: 'HIKE_RETURNED' }]);
  });

  it('two checks running together raise each alert once (R12)', async () => {
    await staff('elena@example.test');
    const anna = await createHiker(prisma, 'anna@example.test');
    const hikeId = await hikeBackAt(anna.hikerId);

    await Promise.all([check.execute(at('20:00')), check.execute(at('20:00'))]);
    await complete.execute(anna.userId, hikeId, at('20:15'));
    // Only the hike lock guards the RETURNED alert: its hours are NULL, outside the unique key.
    await Promise.all([check.execute(at('20:16')), check.execute(at('20:16'))]);

    expect((await alertRows()).map((a) => a.kind)).toEqual(['OVERDUE', 'RETURNED']);
    expect(mailer.sent).toHaveLength(2);
  });

  describe('pop-ups (R9, R10)', () => {
    it('a staff member closes a pop-up for themselves only, the latest shown first', async () => {
      const elena = await staff('elena@example.test');
      const walter = await staff('walter@example.test', 'WARDEN');
      const anna = await createHiker(prisma, 'anna@example.test');
      await hikeBackAt(anna.hikerId);
      await check.execute(at('20:00'));
      await check.execute(at('21:00'));
      const [threeHours, twoHours] = await list.execute(elena);
      expect([threeHours.hoursOverdue, twoHours.hoursOverdue]).toEqual([3, 2]);

      await dismiss.execute(elena, threeHours.id, at('21:05'));
      await dismiss.execute(elena, threeHours.id, at('21:06'));

      expect((await list.execute(elena)).map((a) => a.id)).toEqual([twoHours.id]);
      expect((await list.execute(walter)).map((a) => a.id)).toEqual([threeHours.id, twoHours.id]);
      expect(await prisma.hikeAlertDismissal.count()).toBe(1);
    });

    it('closing an alert that does not exist or was skipped answers NOT_FOUND', async () => {
      const elena = await staff('elena@example.test');
      const anna = await createHiker(prisma, 'anna@example.test');
      await hikeBackAt(anna.hikerId);
      // First check at 21:00: hour 2 skipped, hour 3 sent.
      await check.execute(at('21:00'));
      const skipped = await prisma.hikeAlert.findFirstOrThrow({ where: { skipped: true } });

      await expect(dismiss.execute(elena, skipped.id, at('21:05'))).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(dismiss.execute(elena, 999, at('21:05'))).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });

  it('the database refuses a second alert for the same hour and an hour out of 2-6', async () => {
    const anna = await createHiker(prisma, 'anna@example.test');
    const hikeId = await hikeBackAt(anna.hikerId);
    await prisma.hikeAlert.create({ data: { hikeId, kind: 'OVERDUE', hoursOverdue: 2 } });

    await expect(
      prisma.hikeAlert.create({ data: { hikeId, kind: 'OVERDUE', hoursOverdue: 2 } }),
    ).rejects.toThrow();
    await expect(
      prisma.hikeAlert.create({ data: { hikeId, kind: 'OVERDUE', hoursOverdue: 7 } }),
    ).rejects.toThrow();
  });
});
