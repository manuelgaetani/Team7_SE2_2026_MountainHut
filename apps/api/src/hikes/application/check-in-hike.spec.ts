import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Role } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import type { Hike } from '../domain/hike.js';
import { CheckInHike } from './check-in-hike.js';
import { HikesRepository } from './hikes.repository.port.js';

// MH-21: the hiker checks in their own hike, the staff (EMPLOYEE, WARDEN) any hike, from the
// planned departure until the expected return. A second check-in keeps the time of the first.

// 28 November 2026, 10:00 in Rome (UTC+1).
const NOW = new Date('2026-11-28T09:00:00.000Z');
// The instant stored by the check-in, as the repository reads it back.
const CHECKED_IN = new Date('2026-11-28T09:00:00.000Z');
const EARLIER = new Date('2026-11-28T08:15:00.000Z');

const stored = (patch: Partial<Hike> = {}): Hike => ({
  id: 12,
  hikerId: 7,
  predefinedHikeId: null,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureAt: '2026-11-28T08:00',
  returnAt: '2026-11-28T17:30',
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  ...patch,
});

describe('CheckInHike', () => {
  let useCase: CheckInHike;
  const uow = { run: vi.fn() };
  // Called when the unit of work starts and ends, to tell which calls ran inside it.
  const runStarted = vi.fn();
  const runEnded = vi.fn();
  const inRun = (fn: Mock, call = 0) => {
    const at = fn.mock.invocationCallOrder[call];
    return at > runStarted.mock.invocationCallOrder[0] && at < runEnded.mock.invocationCallOrder[0];
  };

  const repo = {
    findById: vi.fn(),
    findHikerIdByUserId: vi.fn(),
    markCheckedIn: vi.fn(),
  };
  const config = { bookingTimeZone: 'Europe/Rome' };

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
    // First read: not checked in; read again after the update: checked in now.
    repo.findById
      .mockResolvedValueOnce(stored())
      .mockResolvedValueOnce(stored({ checkedInAt: CHECKED_IN }));
    repo.findHikerIdByUserId.mockResolvedValue(7);
    repo.markCheckedIn.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        CheckInHike,
        { provide: UnitOfWork, useValue: uow },
        { provide: HikesRepository, useValue: repo },
        { provide: AppConfig, useValue: config },
      ],
    }).compile();
    useCase = module.get(CheckInHike);
  });

  const rejection = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  };

  // A single read for the cases that stop before the update.
  const onlyRead = (hike: Hike | null) => {
    repo.findById.mockReset();
    repo.findById.mockResolvedValue(hike);
  };

  // Black box:
  describe('black-box', () => {
    it('checks in the hike of the hiker and returns it with the check-in time', async () => {
      await expect(useCase.execute(1, 'HIKER', 12, NOW)).resolves.toEqual({
        id: 12,
        destination: 'Monte Vettore',
        route: 'From Forca di Presta',
        passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
        departureDate: '2026-11-28',
        departureTime: '08:00',
        returnDate: '2026-11-28',
        returnTime: '17:30',
        predefinedHikeId: null,
        checkedInAt: '2026-11-28T09:00:00.000Z',
        completedAt: null,
        cancelled: false,
        partySize: null,
        partyMembers: [],
      });
      expect(repo.markCheckedIn).toHaveBeenCalledWith(12, NOW);
    });

    describe('who can check in', () => {
      it('lets the hiker check in their own hike', async () => {
        await useCase.execute(1, 'HIKER', 12, NOW);
        expect(repo.findHikerIdByUserId).toHaveBeenCalledWith(1);
        expect(repo.markCheckedIn).toHaveBeenCalledTimes(1);
      });

      it.each<Role>(['EMPLOYEE', 'WARDEN'])(
        'lets the %s check in any hike, without looking for a hiker profile',
        async (staff) => {
          const res = await useCase.execute(3, staff, 12, NOW);
          expect(res.checkedInAt).toBe('2026-11-28T09:00:00.000Z');
          expect(repo.findHikerIdByUserId).not.toHaveBeenCalled();
          expect(repo.markCheckedIn).toHaveBeenCalledWith(12, NOW);
        },
      );

      it('is forbidden for a hiker on the hike of another hiker, and changes nothing', async () => {
        repo.findHikerIdByUserId.mockResolvedValue(8);
        const error = await rejection(useCase.execute(1, 'HIKER', 12, NOW));
        expect(error.code).toBe('FORBIDDEN');
        expect(error.message).toBe('You can check in only your own hikes');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
      });

      it('is forbidden for a user without a hiker profile', async () => {
        repo.findHikerIdByUserId.mockResolvedValue(null);
        const error = await rejection(useCase.execute(1, 'HIKER', 12, NOW));
        expect(error.code).toBe('FORBIDDEN');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
      });
    });

    describe('unknown hike', () => {
      it.each<Role>(['HIKER', 'EMPLOYEE', 'WARDEN'])(
        'is not found for the %s, without checking the owner or updating',
        async (role) => {
          onlyRead(null);
          const error = await rejection(useCase.execute(1, role, 999, NOW));
          expect(error.code).toBe('NOT_FOUND');
          expect(error.message).toBe('Hike not found');
          expect(repo.findById).toHaveBeenCalledWith(999);
          expect(repo.findHikerIdByUserId).not.toHaveBeenCalled();
          expect(repo.markCheckedIn).not.toHaveBeenCalled();
        },
      );
    });

    describe('when the hike can be checked in (hut time, Europe/Rome)', () => {
      it.each([
        ['one minute before the departure', '2026-11-28T06:59:00.000Z'],
        ['the day before', '2026-11-27T09:00:00.000Z'],
      ])('refuses %s: not started yet', async (_case, iso) => {
        onlyRead(stored());
        const error = await rejection(useCase.execute(1, 'HIKER', 12, new Date(iso)));
        expect(error.code).toBe('CONFLICT');
        expect(error.message).toBe('The hike has not started yet');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
      });

      it.each([
        ['at the minute of the departure', '2026-11-28T07:00:00.000Z'],
        ['59 seconds into the minute of the departure', '2026-11-28T07:00:59.000Z'],
        ['one minute before the return', '2026-11-28T16:29:00.000Z'],
        ['59 seconds into the last minute before the return', '2026-11-28T16:29:59.000Z'],
      ])('accepts %s', async (_case, iso) => {
        const now = new Date(iso);
        await useCase.execute(1, 'HIKER', 12, now);
        expect(repo.markCheckedIn).toHaveBeenCalledWith(12, now);
      });

      it.each([
        ['at the minute of the return', '2026-11-28T16:30:00.000Z'],
        ['the day after', '2026-11-29T09:00:00.000Z'],
      ])('refuses %s: already over', async (_case, iso) => {
        onlyRead(stored());
        const error = await rejection(useCase.execute(1, 'HIKER', 12, new Date(iso)));
        expect(error.code).toBe('CONFLICT');
        expect(error.message).toBe('The hike is already over');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
      });

      it.each<Role>(['EMPLOYEE', 'WARDEN'])(
        'applies the same time window to the %s',
        async (staff) => {
          onlyRead(stored());
          const error = await rejection(
            useCase.execute(3, staff, 12, new Date('2026-11-28T06:59:00.000Z')),
          );
          expect(error.code).toBe('CONFLICT');
        },
      );

      it('uses summer time in July: 08:00 in Rome is 06:00 UTC', async () => {
        const july = stored({ departureAt: '2026-07-15T08:00', returnAt: '2026-07-15T18:00' });
        onlyRead(july);
        const early = await rejection(
          useCase.execute(1, 'HIKER', 12, new Date('2026-07-15T05:59:00.000Z')),
        );
        expect(early.message).toBe('The hike has not started yet');

        repo.findById.mockReset();
        repo.findById
          .mockResolvedValueOnce(july)
          .mockResolvedValueOnce({ ...july, checkedInAt: CHECKED_IN });
        await useCase.execute(1, 'HIKER', 12, new Date('2026-07-15T06:00:00.000Z'));
        expect(repo.markCheckedIn).toHaveBeenCalledTimes(1);
      });
    });

    describe('a hike already checked in', () => {
      it('returns it with the time of the first check-in, without updating', async () => {
        onlyRead(stored({ checkedInAt: EARLIER }));
        const res = await useCase.execute(1, 'HIKER', 12, NOW);
        expect(res.checkedInAt).toBe('2026-11-28T08:15:00.000Z');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
        expect(repo.findById).toHaveBeenCalledTimes(1);
      });

      it('returns it even after the expected return, without a conflict', async () => {
        onlyRead(stored({ checkedInAt: EARLIER }));
        const res = await useCase.execute(3, 'EMPLOYEE', 12, new Date('2026-11-29T09:00:00.000Z'));
        expect(res.checkedInAt).toBe('2026-11-28T08:15:00.000Z');
        expect(repo.markCheckedIn).not.toHaveBeenCalled();
      });

      it('is still forbidden for a hiker who does not own it', async () => {
        onlyRead(stored({ checkedInAt: EARLIER }));
        repo.findHikerIdByUserId.mockResolvedValue(8);
        const error = await rejection(useCase.execute(1, 'HIKER', 12, NOW));
        expect(error.code).toBe('FORBIDDEN');
      });
    });
  });

  // White box
  describe('white-box', () => {
    it('runs every read and the update in one unit of work', async () => {
      await useCase.execute(1, 'HIKER', 12, NOW);
      expect(uow.run).toHaveBeenCalledTimes(1);
      expect(inRun(repo.findById, 0)).toBe(true);
      expect(inRun(repo.findHikerIdByUserId)).toBe(true);
      expect(inRun(repo.markCheckedIn)).toBe(true);
      expect(inRun(repo.findById, 1)).toBe(true);
    });

    it('reads the hike, checks the owner, updates, then reads the hike again', async () => {
      await useCase.execute(1, 'HIKER', 12, NOW);
      const [firstRead, secondRead] = repo.findById.mock.invocationCallOrder;
      const owner = repo.findHikerIdByUserId.mock.invocationCallOrder[0];
      const update = repo.markCheckedIn.mock.invocationCallOrder[0];
      expect(firstRead).toBeLessThan(owner);
      expect(owner).toBeLessThan(update);
      expect(update).toBeLessThan(secondRead);
      expect(repo.findById).toHaveBeenNthCalledWith(2, 12);
    });

    it('checks the owner before the time window: a stranger gets 403, not 409', async () => {
      onlyRead(stored());
      repo.findHikerIdByUserId.mockResolvedValue(8);
      const error = await rejection(
        useCase.execute(1, 'HIKER', 12, new Date('2026-11-29T09:00:00.000Z')),
      );
      expect(error.code).toBe('FORBIDDEN');
    });

    it('returns the time read again, so a concurrent first check-in wins', async () => {
      repo.findById.mockReset();
      repo.findById
        .mockResolvedValueOnce(stored())
        .mockResolvedValueOnce(stored({ checkedInAt: EARLIER }));
      const res = await useCase.execute(1, 'HIKER', 12, NOW);
      expect(repo.markCheckedIn).toHaveBeenCalledWith(12, NOW);
      expect(res.checkedInAt).toBe('2026-11-28T08:15:00.000Z');
    });

    it('is not found when the hike disappears between the update and the read', async () => {
      repo.findById.mockReset();
      repo.findById.mockResolvedValueOnce(stored()).mockResolvedValueOnce(null);
      const error = await rejection(useCase.execute(3, 'WARDEN', 12, NOW));
      expect(error.code).toBe('NOT_FOUND');
      expect(error.message).toBe('Hike not found');
    });

    it('treats a hike without the checkedInAt field as not checked in', async () => {
      repo.findById.mockReset();
      const legacy: Hike = stored();
      delete legacy.checkedInAt;
      repo.findById
        .mockResolvedValueOnce(legacy)
        .mockResolvedValueOnce({ ...legacy, checkedInAt: CHECKED_IN });
      await useCase.execute(1, 'HIKER', 12, NOW);
      expect(repo.markCheckedIn).toHaveBeenCalledTimes(1);
    });

    it('compares the times in the configured time zone', async () => {
      config.bookingTimeZone = 'UTC';
      onlyRead(stored());
      // 07:59 UTC is before the 08:00 departure in UTC, while in Rome it would be 08:59.
      const error = await rejection(
        useCase.execute(1, 'HIKER', 12, new Date('2026-11-28T07:59:00.000Z')),
      );
      expect(error.message).toBe('The hike has not started yet');
    });

    it('propagates a database error of the update', async () => {
      const failure = new Error('connection lost');
      repo.markCheckedIn.mockRejectedValue(failure);
      await expect(useCase.execute(1, 'HIKER', 12, NOW)).rejects.toBe(failure);
    });
  });

  // TODO(MH-21-integration): add PostgreSQL integration tests of two concurrent check-ins
  // TODO(MH-21-e2e): add Playwright E2E tests of the check-in
});
