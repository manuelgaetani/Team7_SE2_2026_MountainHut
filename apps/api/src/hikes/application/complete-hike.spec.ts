import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import type { Hike } from '../domain/hike.js';
import { CheckOverdueHikes } from './check-overdue-hikes.js';
import { CompleteHike } from './complete-hike.js';
import { HikesRepository } from './hikes.repository.port.js';

// MH-22: a hiker marks their hike as safely completed; before the departure this cancels it
// (R1, R2, R3, R4, R5, R8).

// A hike leaving on Saturday 28 November 2026 at 08:00 and back at 17:00, hut local time (UTC+1).
const DURING = new Date('2026-11-28T12:00:00.000Z'); // 13:00 in Rome
const BEFORE = new Date('2026-11-27T18:00:00.000Z'); // 19:00 the day before

const stored = (patch: Partial<Hike> = {}): Hike => ({
  id: 12,
  hikerId: 7,
  predefinedHikeId: null,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta'],
  departureAt: '2026-11-28T08:00',
  returnAt: '2026-11-28T17:00',
  completedAt: null,
  cancelled: false,
  ...patch,
});

describe('CompleteHike', () => {
  let useCase: CompleteHike;
  const uow = { run: vi.fn() };
  // Called when the unit of work starts and ends, to tell which calls ran inside it.
  const runStarted = vi.fn();
  const runEnded = vi.fn();
  const order = (fn: Mock) => fn.mock.invocationCallOrder[0];
  const calledInRun = (fn: Mock) => order(fn) > order(runStarted) && order(fn) < order(runEnded);

  const repo = { findHikerIdByUserId: vi.fn(), lockHike: vi.fn(), complete: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome' };
  const overdueCheck = { executeReturned: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    config.bookingTimeZone = 'Europe/Rome';
    uow.run.mockImplementation(async (work: () => Promise<unknown>) => {
      runStarted();
      try {
        return await work();
      } finally {
        runEnded();
      }
    });
    overdueCheck.executeReturned.mockResolvedValue([]);
    repo.findHikerIdByUserId.mockResolvedValue(7);
    repo.lockHike.mockResolvedValue(stored());
    repo.complete.mockImplementation((id: number, at: Date, cancelled: boolean) =>
      Promise.resolve(stored({ id, completedAt: at.toISOString(), cancelled })),
    );

    const module = await Test.createTestingModule({
      providers: [
        CompleteHike,
        { provide: UnitOfWork, useValue: uow },
        { provide: HikesRepository, useValue: repo },
        { provide: AppConfig, useValue: config },
        { provide: CheckOverdueHikes, useValue: overdueCheck },
      ],
    }).compile();
    useCase = module.get(CompleteHike);
  });

  const rejection = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  };

  // ---------------------------------------------------------------------------------------
  // Black box: what the story asks, seen from outside.
  // ---------------------------------------------------------------------------------------
  describe('black-box', () => {
    it('marks a hike under way as completed and returns it (R3)', async () => {
      await expect(useCase.execute(1, 12, DURING)).resolves.toEqual({
        id: 12,
        destination: 'Monte Vettore',
        route: 'From Forca di Presta',
        passagePoints: ['Forca di Presta'],
        departureDate: '2026-11-28',
        departureTime: '08:00',
        returnDate: '2026-11-28',
        returnTime: '17:00',
        predefinedHikeId: null,
        checkedInAt: null,
        completedAt: '2026-11-28T12:00:00.000Z',
        cancelled: false,
        partySize: null,
        partyMembers: [],
      });
      expect(repo.complete).toHaveBeenCalledWith(12, DURING, false);
    });

    it('raises the RETURNED alert at once after a completion, not awaited (MH-24)', async () => {
      overdueCheck.executeReturned.mockRejectedValue(new Error('smtp down'));
      await expect(useCase.execute(1, 12, DURING)).resolves.toMatchObject({ cancelled: false });
      expect(overdueCheck.executeReturned).toHaveBeenCalledWith(DURING);
    });

    it('raises no RETURNED alert for a cancellation', async () => {
      await useCase.execute(1, 12, BEFORE);
      expect(overdueCheck.executeReturned).not.toHaveBeenCalled();
    });

    it('cancels a hike that has not started yet (R4)', async () => {
      const res = await useCase.execute(1, 12, BEFORE);
      expect(res).toMatchObject({ completedAt: '2026-11-27T18:00:00.000Z', cancelled: true });
      expect(repo.complete).toHaveBeenCalledWith(12, BEFORE, true);
    });

    it('completes a hike after its expected return (R3)', async () => {
      const late = new Date('2026-11-28T20:00:00.000Z'); // 21:00 in Rome
      await expect(useCase.execute(1, 12, late)).resolves.toMatchObject({ cancelled: false });
    });

    describe('hiker profile (R1)', () => {
      it('is forbidden for a user without a hiker profile, and changes nothing', async () => {
        repo.findHikerIdByUserId.mockResolvedValue(null);
        const error = await rejection(useCase.execute(1, 12, DURING));
        expect(error.code).toBe('FORBIDDEN');
        expect(error.message).toBe('A hiker profile is required to complete a hike');
        expect(repo.lockHike).not.toHaveBeenCalled();
        expect(repo.complete).not.toHaveBeenCalled();
      });
    });

    describe('own hike only (R2)', () => {
      it('is not found when the hike does not exist', async () => {
        repo.lockHike.mockResolvedValue(null);
        const error = await rejection(useCase.execute(1, 99, DURING));
        expect(error.code).toBe('NOT_FOUND');
        expect(error.message).toBe('Hike not found');
        expect(repo.complete).not.toHaveBeenCalled();
      });

      it("is not found, not forbidden, for another hiker's hike: its id stays hidden", async () => {
        repo.lockHike.mockResolvedValue(stored({ hikerId: 8 }));
        const error = await rejection(useCase.execute(1, 12, DURING));
        expect(error.code).toBe('NOT_FOUND');
        expect(error.message).toBe('Hike not found');
        expect(repo.complete).not.toHaveBeenCalled();
      });

      it.each([
        ['completed', { completedAt: '2026-11-28T11:00:00.000Z', cancelled: false }],
        ['cancelled', { completedAt: '2026-11-27T10:00:00.000Z', cancelled: true }],
      ])(
        "is not found, not a conflict, for another hiker's %s hike: its state stays hidden",
        async (_state, closed) => {
          repo.lockHike.mockResolvedValue(stored({ hikerId: 8, ...closed }));
          const error = await rejection(useCase.execute(1, 12, DURING));
          expect(error.code).toBe('NOT_FOUND');
          expect(repo.complete).not.toHaveBeenCalled();
        },
      );
    });

    describe('once only (R5)', () => {
      it('conflicts when the hike is already completed', async () => {
        repo.lockHike.mockResolvedValue(stored({ completedAt: '2026-11-28T11:00:00.000Z' }));
        const error = await rejection(useCase.execute(1, 12, DURING));
        expect(error.code).toBe('CONFLICT');
        expect(error.message).toBe('This hike is already marked as completed');
        expect(repo.complete).not.toHaveBeenCalled();
      });

      it('conflicts when the hike is already cancelled', async () => {
        repo.lockHike.mockResolvedValue(
          stored({ completedAt: '2026-11-27T10:00:00.000Z', cancelled: true }),
        );
        const error = await rejection(useCase.execute(1, 12, DURING));
        expect(error.code).toBe('CONFLICT');
        expect(error.message).toBe('This hike is already cancelled');
        expect(repo.complete).not.toHaveBeenCalled();
      });
    });
  });

  // ---------------------------------------------------------------------------------------
  // White box: the order of the calls and the time zone.
  // ---------------------------------------------------------------------------------------
  describe('white-box', () => {
    it('runs the checks, the lock and the update inside one unit of work (R8)', async () => {
      await useCase.execute(1, 12, DURING);
      expect(uow.run).toHaveBeenCalledTimes(1);
      expect(calledInRun(repo.findHikerIdByUserId)).toBe(true);
      expect(calledInRun(repo.lockHike)).toBe(true);
      expect(calledInRun(repo.complete)).toBe(true);
    });

    it('locks the hike before deciding, so two completions run one after the other', async () => {
      await useCase.execute(1, 12, DURING);
      expect(repo.findHikerIdByUserId).toHaveBeenCalledWith(1);
      expect(repo.lockHike).toHaveBeenCalledWith(12);
      expect(order(repo.lockHike)).toBeLessThan(order(repo.complete));
    });

    it('compares the departure with the hut-local time, not with UTC', async () => {
      // 07:30 UTC is 08:30 in Rome: the hike has started there, not yet in UTC.
      const now = new Date('2026-11-28T07:30:00.000Z');
      await useCase.execute(1, 12, now);
      expect(repo.complete).toHaveBeenCalledWith(12, now, false);
    });

    it('follows the configured time zone', async () => {
      config.bookingTimeZone = 'UTC';
      const now = new Date('2026-11-28T07:30:00.000Z');
      await useCase.execute(1, 12, now);
      expect(repo.complete).toHaveBeenCalledWith(12, now, true);
    });

    it('treats the minute of the departure as started (issue #53)', async () => {
      const now = new Date('2026-11-28T07:00:30.000Z'); // 08:00:30 in Rome
      await useCase.execute(1, 12, now);
      expect(repo.complete).toHaveBeenCalledWith(12, now, false);
    });

    it('follows the summer time of the hut (UTC+2) at the departure minute', async () => {
      // A hike leaving on 15 July 2026 at 08:00 in Rome, that is 06:00 UTC.
      repo.lockHike.mockResolvedValue(
        stored({ departureAt: '2026-07-15T08:00', returnAt: '2026-07-15T17:00' }),
      );
      const lastMinute = new Date('2026-07-15T05:59:59.000Z'); // 07:59:59 in Rome
      const departure = new Date('2026-07-15T06:00:00.000Z'); // 08:00 in Rome
      await useCase.execute(1, 12, lastMinute);
      await useCase.execute(1, 12, departure);
      expect(repo.complete).toHaveBeenNthCalledWith(1, 12, lastMinute, true);
      expect(repo.complete).toHaveBeenNthCalledWith(2, 12, departure, false);
    });

    it('completes, not cancels, in the minute of the expected return', async () => {
      const now = new Date('2026-11-28T16:00:00.000Z'); // 17:00 in Rome
      await useCase.execute(1, 12, now);
      expect(repo.complete).toHaveBeenCalledWith(12, now, false);
    });

    it('checks the hiker profile before locking the hike', async () => {
      await useCase.execute(1, 12, DURING);
      expect(order(repo.findHikerIdByUserId)).toBeLessThan(order(repo.lockHike));
    });

    it('does not update the hike when the lock fails', async () => {
      const failure = new Error('lock timeout');
      repo.lockHike.mockRejectedValue(failure);
      await expect(useCase.execute(1, 12, DURING)).rejects.toBe(failure);
      expect(repo.complete).not.toHaveBeenCalled();
    });

    it('propagates an error of the repository', async () => {
      const failure = new Error('connection lost');
      repo.complete.mockRejectedValue(failure);
      await expect(useCase.execute(1, 12, DURING)).rejects.toBe(failure);
    });
  });
});
