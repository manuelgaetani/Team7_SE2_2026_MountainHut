import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import type { Hike, HikeParty } from '../domain/hike.js';
import { HikesRepository } from './hikes.repository.port.js';
import { UpdateHikeParty } from './update-hike-party.js';

// MH-23 (story clarification, R5): the hiker gives or changes the party of their hike until the
// planned departure. The party sent replaces the stored one.

// A hike leaving on Saturday 28 November 2026 at 08:00, hut local time (UTC+1).
const BEFORE = new Date('2026-11-27T18:00:00.000Z'); // 19:00 the day before
const LAST_MINUTE = new Date('2026-11-28T06:59:00.000Z'); // 07:59 in Rome
const AT_DEPARTURE = new Date('2026-11-28T07:00:00.000Z'); // 08:00 in Rome

const stored = (patch: Partial<Hike> = {}): Hike => ({
  id: 12,
  hikerId: 7,
  predefinedHikeId: null,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureAt: '2026-11-28T08:00',
  returnAt: '2026-11-28T17:00',
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  partySize: null,
  partyMembers: [],
  ...patch,
});

const marco = { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' };
const luca = { firstName: 'Luca', lastName: 'Verdi' };

describe('UpdateHikeParty', () => {
  let useCase: UpdateHikeParty;
  const uow = { run: vi.fn() };
  const runStarted = vi.fn();
  const runEnded = vi.fn();
  const order = (fn: Mock) => fn.mock.invocationCallOrder[0];
  const calledInRun = (fn: Mock) => order(fn) > order(runStarted) && order(fn) < order(runEnded);

  const repo = { findHikerIdByUserId: vi.fn(), lockHike: vi.fn(), replaceParty: vi.fn() };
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
    repo.findHikerIdByUserId.mockResolvedValue(7);
    repo.lockHike.mockResolvedValue(stored());
    repo.replaceParty.mockImplementation((id: number, party: HikeParty) =>
      Promise.resolve(stored({ id, ...party })),
    );

    const module = await Test.createTestingModule({
      providers: [
        UpdateHikeParty,
        { provide: UnitOfWork, useValue: uow },
        { provide: HikesRepository, useValue: repo },
        { provide: AppConfig, useValue: config },
      ],
    }).compile();
    useCase = module.get(UpdateHikeParty);
  });

  const rejection = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  };

  describe('change allowed', () => {
    it('replaces the party and returns the hike with it', async () => {
      const res = await useCase.execute(
        1,
        12,
        { partySize: 3, partyMembers: [marco, luca] },
        BEFORE,
      );

      expect(repo.replaceParty).toHaveBeenCalledWith(12, {
        partySize: 3,
        partyMembers: [marco, { ...luca, phone: null }],
      });
      expect(res).toMatchObject({
        id: 12,
        partySize: 3,
        partyMembers: [marco, { ...luca, phone: null }],
      });
    });

    it('removes size and members with an empty body', async () => {
      repo.lockHike.mockResolvedValue(stored({ partySize: 2, partyMembers: [{ ...marco }] }));
      const res = await useCase.execute(1, 12, {}, BEFORE);

      expect(repo.replaceParty).toHaveBeenCalledWith(12, { partySize: null, partyMembers: [] });
      expect(res).toMatchObject({ partySize: null, partyMembers: [] });
    });

    it('keeps the members in the order given', async () => {
      await useCase.execute(1, 12, { partyMembers: [luca, marco] }, BEFORE);
      expect(repo.replaceParty).toHaveBeenCalledWith(12, {
        partySize: null,
        partyMembers: [{ ...luca, phone: null }, marco],
      });
    });

    it('allows the change in the last minute before the departure', async () => {
      await expect(useCase.execute(1, 12, { partySize: 2 }, LAST_MINUTE)).resolves.toMatchObject({
        partySize: 2,
      });
    });

    it('reads the hiker, locks the hike and replaces the party in one unit of work', async () => {
      await useCase.execute(1, 12, { partySize: 2 }, BEFORE);
      expect(uow.run).toHaveBeenCalledTimes(1);
      expect(repo.findHikerIdByUserId).toHaveBeenCalledWith(1);
      expect(repo.lockHike).toHaveBeenCalledWith(12);
      expect(calledInRun(repo.findHikerIdByUserId)).toBe(true);
      expect(calledInRun(repo.lockHike)).toBe(true);
      expect(calledInRun(repo.replaceParty)).toBe(true);
      expect(order(repo.lockHike)).toBeLessThan(order(repo.replaceParty));
    });

    it('reads the time in the time zone of the hut', async () => {
      config.bookingTimeZone = 'UTC';
      // 07:59 in UTC: still before the departure at 08:00.
      await expect(
        useCase.execute(1, 12, {}, new Date('2026-11-28T07:59:00.000Z')),
      ).resolves.toBeDefined();
    });
  });

  describe('change refused', () => {
    it('refuses a user without a hiker profile (403), without locking', async () => {
      repo.findHikerIdByUserId.mockResolvedValue(null);
      const error = await rejection(useCase.execute(1, 12, {}, BEFORE));
      expect(error.code).toBe('FORBIDDEN');
      expect(error.message).toBe('A hiker profile is required to change a party');
      expect(repo.lockHike).not.toHaveBeenCalled();
    });

    it('refuses a hike that does not exist (404)', async () => {
      repo.lockHike.mockResolvedValue(null);
      const error = await rejection(useCase.execute(1, 99, {}, BEFORE));
      expect(error.code).toBe('NOT_FOUND');
      expect(error.message).toBe('Hike not found');
      expect(repo.replaceParty).not.toHaveBeenCalled();
    });

    it('refuses the hike of another hiker as if it did not exist (404)', async () => {
      repo.lockHike.mockResolvedValue(stored({ hikerId: 8 }));
      const error = await rejection(useCase.execute(1, 12, {}, BEFORE));
      expect(error.code).toBe('NOT_FOUND');
      expect(error.message).toBe('Hike not found');
      expect(repo.replaceParty).not.toHaveBeenCalled();
    });

    it('refuses the change at the departure (422)', async () => {
      const error = await rejection(useCase.execute(1, 12, { partySize: 2 }, AT_DEPARTURE));
      expect(error.code).toBe('UNPROCESSABLE');
      expect(error.message).toBe('The party can be changed only before the planned departure');
      expect(repo.replaceParty).not.toHaveBeenCalled();
    });

    it('refuses a completed hike (409)', async () => {
      repo.lockHike.mockResolvedValue(stored({ completedAt: '2026-11-28T16:00:00.000Z' }));
      const error = await rejection(useCase.execute(1, 12, {}, BEFORE));
      expect(error.code).toBe('CONFLICT');
      expect(error.message).toBe('This hike is already marked as completed');
      expect(repo.replaceParty).not.toHaveBeenCalled();
    });

    it('refuses a cancelled hike (409)', async () => {
      repo.lockHike.mockResolvedValue(
        stored({ completedAt: '2026-11-27T17:00:00.000Z', cancelled: true }),
      );
      const error = await rejection(useCase.execute(1, 12, {}, BEFORE));
      expect(error.code).toBe('CONFLICT');
      expect(error.message).toBe('This hike is already cancelled');
    });
  });
});
