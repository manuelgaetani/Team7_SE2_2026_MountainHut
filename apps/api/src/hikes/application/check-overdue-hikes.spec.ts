import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AppConfig } from '../../config/app-config.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import type { Hike } from '../domain/hike.js';
import { CheckOverdueHikes } from './check-overdue-hikes.js';
import { HikeAlertNotifier } from './hike-alert-notifier.port.js';
import { HikeAlertsRepository } from './hike-alerts.repository.port.js';
import type { OverdueCandidate } from './hike-alerts.repository.port.js';
import { HikesRepository } from './hikes.repository.port.js';

// MH-24 white box: the check run every minute. OVERDUE alerts at 2..6 hours after the expected
// return of an open hike (R2, R4, R5), none for a completed or cancelled hike (R3), the decision
// taken again under the hike lock (R12), a RETURNED alert when an alerted hiker is back (story
// clarification, R8), and the emails sent only after the alerts are stored (R6, R7).

// TODO(MH-24-e2e): add Playwright E2E tests

// Friday 11 December 2026, 21:00 in Rome (UTC+1).
const NOW = new Date('2026-12-11T20:00:00.000Z');

const stored = (patch: Partial<Hike> = {}): Hike => ({
  id: 12,
  hikerId: 7,
  predefinedHikeId: null,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureAt: '2026-12-11T08:00',
  // 3 real hours before NOW.
  returnAt: '2026-12-11T18:00',
  completedAt: null,
  cancelled: false,
  ...patch,
});

const candidate = (patch: Partial<OverdueCandidate> = {}): OverdueCandidate => ({
  hikeId: 12,
  returnAt: '2026-12-11T18:00',
  lastHours: null,
  ...patch,
});

describe('CheckOverdueHikes', () => {
  let useCase: CheckOverdueHikes;
  const uow = { run: vi.fn() };
  const runStarted = vi.fn();
  const runEnded = vi.fn();
  const first = (fn: Mock) => fn.mock.invocationCallOrder[0];
  const last = (fn: Mock) => fn.mock.invocationCallOrder.at(-1) ?? 0;

  const hikes = { lockHike: vi.fn() };
  const alerts = {
    findOverdueCandidates: vi.fn(),
    findReturnedCandidates: vi.fn(),
    findLastOverdueHours: vi.fn(),
    hasReturnedAlert: vi.fn(),
    createOverdue: vi.fn(),
    createReturned: vi.fn(),
  };
  const notifier = { notify: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome' };
  let nextId: number;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    config.bookingTimeZone = 'Europe/Rome';
    nextId = 100;
    uow.run.mockImplementation(async (work: () => Promise<unknown>) => {
      runStarted();
      try {
        return await work();
      } finally {
        runEnded();
      }
    });
    alerts.findOverdueCandidates.mockResolvedValue([]);
    alerts.findReturnedCandidates.mockResolvedValue([]);
    alerts.findLastOverdueHours.mockResolvedValue(null);
    alerts.hasReturnedAlert.mockResolvedValue(false);
    alerts.createOverdue.mockImplementation(() => Promise.resolve(nextId++));
    alerts.createReturned.mockImplementation(() => Promise.resolve(nextId++));
    hikes.lockHike.mockResolvedValue(stored());
    notifier.notify.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        CheckOverdueHikes,
        { provide: UnitOfWork, useValue: uow },
        { provide: HikesRepository, useValue: hikes },
        { provide: HikeAlertsRepository, useValue: alerts },
        { provide: HikeAlertNotifier, useValue: notifier },
        { provide: AppConfig, useValue: config },
      ],
    }).compile();
    useCase = module.get(CheckOverdueHikes);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('reading the candidates', () => {
    it('reads the open hikes expected back in the last 24 hours, with a 2-hour margin, on the hut clock', async () => {
      await useCase.execute(NOW);
      // NOW is 21:00 in Rome: from 26 hours before to 2 hours after.
      expect(alerts.findOverdueCandidates).toHaveBeenCalledWith(
        '2026-12-10T19:00',
        '2026-12-11T23:00',
      );
    });

    it('reads the window in the configured time zone', async () => {
      config.bookingTimeZone = 'UTC';
      await useCase.execute(NOW);
      expect(alerts.findOverdueCandidates).toHaveBeenCalledWith(
        '2026-12-10T18:00',
        '2026-12-11T22:00',
      );
    });

    it('reads the hikes completed in the last 24 hours for the RETURNED alerts', async () => {
      await useCase.execute(NOW);
      expect(alerts.findReturnedCandidates).toHaveBeenCalledWith(
        new Date('2026-12-10T20:00:00.000Z'),
      );
    });

    it('raises and sends nothing when there are no candidates', async () => {
      await expect(useCase.execute(NOW)).resolves.toEqual({
        overdueAlerts: [],
        returnedAlerts: [],
      });
      expect(uow.run).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('OVERDUE alerts', () => {
    it('opens no transaction for a hike with nothing due (less than 2 hours late)', async () => {
      // 19:30 in Rome: 1 h 30 min before NOW.
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ returnAt: '2026-12-11T19:30' })]);
      await useCase.execute(NOW);
      expect(uow.run).not.toHaveBeenCalled();
      expect(hikes.lockHike).not.toHaveBeenCalled();
      expect(alerts.createOverdue).not.toHaveBeenCalled();
    });

    it('opens no transaction for an hour already alerted', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ lastHours: 3 })]);
      await useCase.execute(NOW);
      expect(uow.run).not.toHaveBeenCalled();
    });

    it('opens no transaction for a hike expected back 24 hours ago or more (R5)', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ returnAt: '2026-12-10T21:00' })]);
      await useCase.execute(NOW);
      expect(uow.run).not.toHaveBeenCalled();
    });

    it('raises the alert of the current hour under the lock of the hike (R2)', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ lastHours: 2 })]);
      alerts.findLastOverdueHours.mockResolvedValue(2);

      await expect(useCase.execute(NOW)).resolves.toEqual({
        overdueAlerts: [100],
        returnedAlerts: [],
      });
      expect(hikes.lockHike).toHaveBeenCalledWith(12);
      expect(alerts.findLastOverdueHours).toHaveBeenCalledWith(12);
      expect(alerts.createOverdue).toHaveBeenCalledOnce();
      expect(alerts.createOverdue).toHaveBeenCalledWith(12, 3, false, NOW);
      // Lock, read and insert all inside the transaction.
      for (const fn of [hikes.lockHike, alerts.findLastOverdueHours, alerts.createOverdue]) {
        expect(first(fn)).toBeGreaterThan(first(runStarted));
        expect(first(fn)).toBeLessThan(first(runEnded));
      }
      expect(first(hikes.lockHike)).toBeLessThan(first(alerts.findLastOverdueHours));
    });

    it('raises the first alert exactly 2 hours after the return', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ returnAt: '2026-12-11T19:00' })]);
      hikes.lockHike.mockResolvedValue(stored({ returnAt: '2026-12-11T19:00' }));
      await useCase.execute(NOW);
      expect(alerts.createOverdue).toHaveBeenCalledWith(12, 2, false, NOW);
    });

    it('records the missed hours as skipped before the alert of the current hour (R4)', async () => {
      // 15:00 in Rome: 6 hours late, nothing recorded.
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ returnAt: '2026-12-11T15:00' })]);
      hikes.lockHike.mockResolvedValue(stored({ returnAt: '2026-12-11T15:00' }));

      const result = await useCase.execute(NOW);

      expect(alerts.createOverdue.mock.calls).toEqual([
        [12, 2, true, NOW],
        [12, 3, true, NOW],
        [12, 4, true, NOW],
        [12, 5, true, NOW],
        [12, 6, false, NOW],
      ]);
      // Only the alert that is sent is returned and emailed.
      expect(result.overdueAlerts).toEqual([104]);
      expect(notifier.notify).toHaveBeenCalledOnce();
      expect(notifier.notify).toHaveBeenCalledWith(104);
    });

    it('raises nothing for a hike completed before the lock was taken (R3)', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate()]);
      hikes.lockHike.mockResolvedValue(stored({ completedAt: '2026-12-11T19:59:00.000Z' }));

      await expect(useCase.execute(NOW)).resolves.toEqual({
        overdueAlerts: [],
        returnedAlerts: [],
      });
      expect(alerts.findLastOverdueHours).not.toHaveBeenCalled();
      expect(alerts.createOverdue).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('raises nothing for a cancelled hike (completed before its departure) (R3)', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate()]);
      hikes.lockHike.mockResolvedValue(
        stored({ completedAt: '2026-12-11T07:00:00.000Z', cancelled: true }),
      );
      await useCase.execute(NOW);
      expect(alerts.createOverdue).not.toHaveBeenCalled();
    });

    it('raises nothing for a hike that no longer exists', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate()]);
      hikes.lockHike.mockResolvedValue(null);
      await useCase.execute(NOW);
      expect(alerts.createOverdue).not.toHaveBeenCalled();
    });

    it('raises nothing when another check stored the hour meanwhile (R12)', async () => {
      // Read without the lock: nothing recorded. Under the lock: hour 3 already there.
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ lastHours: null })]);
      alerts.findLastOverdueHours.mockResolvedValue(3);

      await expect(useCase.execute(NOW)).resolves.toEqual({
        overdueAlerts: [],
        returnedAlerts: [],
      });
      expect(alerts.createOverdue).not.toHaveBeenCalled();
    });

    it('plans again with the hours stored under the lock, not the ones read before', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ lastHours: null })]);
      alerts.findLastOverdueHours.mockResolvedValue(2);
      await useCase.execute(NOW);
      // Hour 2 is stored: no skipped row, only hour 3.
      expect(alerts.createOverdue.mock.calls).toEqual([[12, 3, false, NOW]]);
    });

    it('uses the expected return read under the lock', async () => {
      // The candidate looks 3 hours late, the stored hike only 1 hour late.
      alerts.findOverdueCandidates.mockResolvedValue([candidate()]);
      hikes.lockHike.mockResolvedValue(stored({ returnAt: '2026-12-11T20:00' }));
      await useCase.execute(NOW);
      expect(alerts.createOverdue).not.toHaveBeenCalled();
    });

    it('counts real hours across the spring daylight saving switch (R2)', async () => {
      // 29 March 2026: back at 01:30 (CET, 00:30 UTC); at 02:00 the clocks go to 03:00.
      const hike = { returnAt: '2026-03-29T01:30' };
      alerts.findOverdueCandidates.mockResolvedValue([candidate(hike)]);
      hikes.lockHike.mockResolvedValue(stored(hike));

      // 03:30 on the wall clock is only 1 real hour after the return.
      await useCase.execute(new Date('2026-03-29T01:30:00.000Z'));
      expect(alerts.createOverdue).not.toHaveBeenCalled();

      // 04:30 on the wall clock: 2 real hours.
      const at = new Date('2026-03-29T02:30:00.000Z');
      await useCase.execute(at);
      expect(alerts.createOverdue).toHaveBeenCalledWith(12, 2, false, at);
    });

    it('raises the alerts of several hikes, each in its own transaction', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([
        candidate({ hikeId: 12, lastHours: 2 }),
        candidate({ hikeId: 13, lastHours: 2 }),
      ]);
      alerts.findLastOverdueHours.mockResolvedValue(2);
      hikes.lockHike.mockImplementation((id: number) => Promise.resolve(stored({ id })));

      const result = await useCase.execute(NOW);

      expect(uow.run).toHaveBeenCalledTimes(2);
      expect(result.overdueAlerts).toEqual([100, 101]);
      expect(alerts.createOverdue.mock.calls.map((call) => call[0] as number)).toEqual([12, 13]);
    });

    it('goes on with the other hikes when one fails, and logs the failure', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([
        candidate({ hikeId: 12, lastHours: 2 }),
        candidate({ hikeId: 13, lastHours: 2 }),
      ]);
      alerts.findLastOverdueHours.mockResolvedValue(2);
      hikes.lockHike.mockImplementation((id: number) =>
        id === 12 ? Promise.reject(new Error('deadlock')) : Promise.resolve(stored({ id })),
      );

      const result = await useCase.execute(NOW);

      expect(result.overdueAlerts).toEqual([100]);
      expect(alerts.createOverdue).toHaveBeenCalledWith(13, 3, false, NOW);
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        'Overdue alert of hike 12 not raised',
        expect.any(Error),
      );
    });
  });

  describe('RETURNED alerts (story clarification)', () => {
    const completed = stored({ completedAt: '2026-12-11T19:40:00.000Z' });

    it('raises one RETURNED alert for a hike completed after an alert (R8)', async () => {
      alerts.findReturnedCandidates.mockResolvedValue([12]);
      hikes.lockHike.mockResolvedValue(completed);

      await expect(useCase.execute(NOW)).resolves.toEqual({
        overdueAlerts: [],
        returnedAlerts: [100],
      });
      expect(hikes.lockHike).toHaveBeenCalledWith(12);
      expect(alerts.hasReturnedAlert).toHaveBeenCalledWith(12);
      expect(alerts.createReturned).toHaveBeenCalledWith(12, NOW);
      expect(first(alerts.createReturned)).toBeGreaterThan(first(runStarted));
      expect(first(alerts.createReturned)).toBeLessThan(first(runEnded));
      expect(notifier.notify).toHaveBeenCalledWith(100);
    });

    it('executeReturned raises and emails only the RETURNED alerts', async () => {
      alerts.findReturnedCandidates.mockResolvedValue([12]);
      hikes.lockHike.mockResolvedValue(completed);

      await expect(useCase.executeReturned(NOW)).resolves.toEqual([100]);
      expect(alerts.findOverdueCandidates).not.toHaveBeenCalled();
      expect(notifier.notify).toHaveBeenCalledWith(100);
    });

    it.each([
      ['still open', stored()],
      ['cancelled', stored({ completedAt: '2026-12-11T07:00:00.000Z', cancelled: true })],
      ['missing', null],
    ])('raises nothing for a hike %s under the lock', async (_label, hike) => {
      alerts.findReturnedCandidates.mockResolvedValue([12]);
      hikes.lockHike.mockResolvedValue(hike);
      await useCase.execute(NOW);
      expect(alerts.createReturned).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('raises nothing when the RETURNED alert was stored meanwhile (R12)', async () => {
      alerts.findReturnedCandidates.mockResolvedValue([12]);
      hikes.lockHike.mockResolvedValue(completed);
      alerts.hasReturnedAlert.mockResolvedValue(true);
      await useCase.execute(NOW);
      expect(alerts.createReturned).not.toHaveBeenCalled();
    });

    it('goes on with the other hikes when one fails, and logs the failure', async () => {
      alerts.findReturnedCandidates.mockResolvedValue([12, 13]);
      hikes.lockHike.mockImplementation((id: number) =>
        id === 12
          ? Promise.reject(new Error('deadlock'))
          : Promise.resolve(stored({ id, completedAt: '2026-12-11T19:40:00.000Z' })),
      );

      const result = await useCase.execute(NOW);

      expect(result.returnedAlerts).toEqual([100]);
      expect(alerts.createReturned).toHaveBeenCalledWith(13, NOW);
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        'Returned alert of hike 12 not raised',
        expect.any(Error),
      );
    });
  });

  describe('emails (R6, R7)', () => {
    it('sends the emails only after every alert is stored, OVERDUE first', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate({ hikeId: 12, lastHours: 2 })]);
      alerts.findLastOverdueHours.mockResolvedValue(2);
      alerts.findReturnedCandidates.mockResolvedValue([13]);
      hikes.lockHike.mockImplementation((id: number) =>
        Promise.resolve(
          id === 12 ? stored() : stored({ id, completedAt: '2026-12-11T19:40:00.000Z' }),
        ),
      );

      await useCase.execute(NOW);

      expect(notifier.notify.mock.calls).toEqual([[100], [101]]);
      expect(first(notifier.notify)).toBeGreaterThan(last(runEnded));
    });

    it('sends nothing when no alert is raised', async () => {
      alerts.findOverdueCandidates.mockResolvedValue([candidate()]);
      hikes.lockHike.mockResolvedValue(stored({ completedAt: '2026-12-11T19:59:00.000Z' }));
      await useCase.execute(NOW);
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });
});
