import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import type { HikeWithEmergencyContact } from '../domain/hike.js';
import { GetHikeEmergency } from './get-hike-emergency.js';
import { HikesRepository } from './hikes.repository.port.js';

// MH-25: the warden reads the route, the party and the hiker of an overdue hike (R2-R7).

const MESSAGE = {
  notFound: 'Hike not found',
  cancelled: 'This hike was cancelled: it is not an emergency',
  completed: 'The hiker has marked this hike as completed: it is not an emergency any more',
  notOverdue:
    'This hike is not overdue: its emergency details are available 2 hours after the expected return',
} as const;

// Back on Wednesday 16 December 2026 at 15:00, hut local time (UTC+1): 14:00 UTC.
const OVERDUE = new Date('2026-12-16T16:00:00.000Z'); // 17:00 in Rome, 2 hours later

const stored = (patch: Partial<HikeWithEmergencyContact> = {}): HikeWithEmergencyContact => ({
  id: 42,
  hikerId: 15,
  predefinedHikeId: 2,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
  departureAt: '2026-12-16T08:00',
  returnAt: '2026-12-16T15:00',
  checkedInAt: new Date('2026-12-16T07:05:12.000Z'),
  completedAt: null,
  cancelled: false,
  partySize: 3,
  partyMembers: [
    { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1112223' },
    { firstName: 'Gina', lastName: 'Russo', phone: null },
  ],
  hiker: {
    id: 15,
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    phone: '+39 333 1234567',
    emergencyContact: 'Lucia Rossi, +39 347 7654321',
    notes: 'Asthma, carries an inhaler',
  },
  ...patch,
});

describe('GetHikeEmergency', () => {
  let useCase: GetHikeEmergency;
  const repo = { findWithEmergencyContact: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome' };

  beforeEach(async () => {
    vi.resetAllMocks();
    config.bookingTimeZone = 'Europe/Rome';
    repo.findWithEmergencyContact.mockResolvedValue(stored());

    const module = await Test.createTestingModule({
      providers: [
        GetHikeEmergency,
        { provide: HikesRepository, useValue: repo },
        { provide: AppConfig, useValue: config },
      ],
    }).compile();
    useCase = module.get(GetHikeEmergency);
  });

  const rejection = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  };

  describe('the details of an overdue hike (R4-R7)', () => {
    it('returns the route, the party, the hiker and the real instant of the return', async () => {
      await expect(useCase.execute(42, OVERDUE)).resolves.toEqual({
        id: 42,
        destination: 'Monte Vettore',
        route: 'From Forca di Presta',
        passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
        departureDate: '2026-12-16',
        departureTime: '08:00',
        returnDate: '2026-12-16',
        returnTime: '15:00',
        predefinedHikeId: 2,
        checkedInAt: '2026-12-16T07:05:12.000Z',
        completedAt: null,
        cancelled: false,
        partySize: 3,
        partyMembers: [
          { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1112223' },
          { firstName: 'Gina', lastName: 'Russo', phone: null },
        ],
        hiker: {
          id: 15,
          fullName: 'Mario Rossi',
          email: 'mario.rossi@example.com',
          phone: '+39 333 1234567',
          emergencyContact: 'Lucia Rossi, +39 347 7654321',
          notes: 'Asthma, carries an inhaler',
        },
        expectedReturnAt: '2026-12-16T14:00:00.000Z',
      });
      expect(repo.findWithEmergencyContact).toHaveBeenCalledExactlyOnceWith(42);
    });

    it('sends null and an empty list for a hike without party data and check-in', async () => {
      repo.findWithEmergencyContact.mockResolvedValue(
        stored({ checkedInAt: undefined, partySize: undefined, partyMembers: undefined }),
      );
      const details = await useCase.execute(42, OVERDUE);
      expect(details).toMatchObject({ checkedInAt: null, partySize: null, partyMembers: [] });
    });

    it('keeps null what a temporary hiker (MH-07) does not have', async () => {
      const hiker = {
        id: 15,
        fullName: 'Paolo Neri',
        email: null,
        phone: null,
        emergencyContact: null,
        notes: null,
      };
      repo.findWithEmergencyContact.mockResolvedValue(stored({ hiker }));
      expect((await useCase.execute(42, OVERDUE)).hiker).toEqual(hiker);
    });
  });

  describe('when the hike becomes overdue, on the clock of the hut (R2, R7)', () => {
    it.each([
      // In summer the hut is at UTC+2.
      ['in summer', '2026-07-10T15:00', '2026-07-10T13:00:00.000Z'],
      ['in winter', '2026-12-16T15:00', '2026-12-16T14:00:00.000Z'],
      // The clocks go back at 03:00 on 25 October 2026: 01:30 is still at UTC+2, and 2 real
      // hours later the wall clock reads 02:30, not 03:30.
      ['across the autumn switch', '2026-10-25T01:30', '2026-10-24T23:30:00.000Z'],
      // They go forward at 02:00 on 28 March 2027: 2 real hours after 01:30 it is 04:30.
      ['across the spring switch', '2027-03-28T01:30', '2027-03-28T00:30:00.000Z'],
    ])('opens the details 2 real hours after the return %s', async (_case, returnAt, instant) => {
      repo.findWithEmergencyContact.mockResolvedValue(stored({ returnAt }));
      const twoHoursLater = Date.parse(instant) + 2 * 60 * 60 * 1000;

      const early = await rejection(useCase.execute(42, new Date(twoHoursLater - 1)));
      expect(early).toMatchObject({ code: 'UNPROCESSABLE', message: MESSAGE.notOverdue });

      const details = await useCase.execute(42, new Date(twoHoursLater));
      expect(details.expectedReturnAt).toBe(instant);
    });

    it('reads the expected return in the configured time zone', async () => {
      config.bookingTimeZone = 'UTC';
      const error = await rejection(useCase.execute(42, OVERDUE));
      expect(error.code).toBe('UNPROCESSABLE');
      const oneHourLater = new Date('2026-12-16T17:00:00.000Z');
      const details = await useCase.execute(42, oneHourLater);
      expect(details.expectedReturnAt).toBe('2026-12-16T15:00:00.000Z');
    });
  });

  describe('refusals', () => {
    it('answers NOT_FOUND for a hike that does not exist', async () => {
      repo.findWithEmergencyContact.mockResolvedValue(null);
      const error = await rejection(useCase.execute(999, OVERDUE));
      expect(error).toMatchObject({ code: 'NOT_FOUND', message: MESSAGE.notFound });
    });

    it('answers CONFLICT once the hiker has marked the hike as completed (R3)', async () => {
      repo.findWithEmergencyContact.mockResolvedValue(
        stored({ completedAt: '2026-12-16T15:30:00.000Z' }),
      );
      const error = await rejection(useCase.execute(42, OVERDUE));
      expect(error).toMatchObject({ code: 'CONFLICT', message: MESSAGE.completed });
    });

    it('answers CONFLICT for a cancelled hike, saying it was cancelled (R3)', async () => {
      repo.findWithEmergencyContact.mockResolvedValue(
        stored({ completedAt: '2026-12-15T18:00:00.000Z', cancelled: true }),
      );
      const error = await rejection(useCase.execute(42, OVERDUE));
      expect(error).toMatchObject({ code: 'CONFLICT', message: MESSAGE.cancelled });
    });

    it('lets a database error through', async () => {
      const failure = new Error('connection lost');
      repo.findWithEmergencyContact.mockRejectedValue(failure);
      await expect(useCase.execute(42, OVERDUE)).rejects.toBe(failure);
    });
  });
});
