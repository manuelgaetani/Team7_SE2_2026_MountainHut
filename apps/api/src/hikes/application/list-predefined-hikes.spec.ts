import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PredefinedHike } from '@mountain-hut/shared';
import type { HikesRepository } from './hikes.repository.port.js';
import { ListPredefinedHikes } from './list-predefined-hikes.js';
import { toRegisteredHike } from './to-registered-hike.js';

// MH-20 R7: the hut's list of hikes, to start a registration from one of them.

const predefined: PredefinedHike[] = [
  {
    id: 2,
    destination: 'Monte Vettore',
    route: 'From Forca di Presta via Rifugio Zilioli',
    passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  },
  { id: 3, destination: 'Lago di Pilato', route: 'From Foce', passagePoints: [] },
];

describe('ListPredefinedHikes', () => {
  const repo = { findPredefined: vi.fn() };
  let useCase: ListPredefinedHikes;

  beforeEach(() => {
    vi.resetAllMocks();
    useCase = new ListPredefinedHikes(repo as unknown as HikesRepository);
  });

  it('returns the hut list as the repository gives it', async () => {
    repo.findPredefined.mockResolvedValue(predefined);
    await expect(useCase.execute()).resolves.toEqual(predefined);
    expect(repo.findPredefined).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list when the hut has no predefined hikes', async () => {
    repo.findPredefined.mockResolvedValue([]);
    await expect(useCase.execute()).resolves.toEqual([]);
  });
});

describe('toRegisteredHike', () => {
  it('splits the local moments into date and time and drops the hiker', () => {
    expect(
      toRegisteredHike({
        id: 1,
        hikerId: 7,
        predefinedHikeId: 2,
        destination: 'Monte Vettore',
        route: 'From Forca di Presta',
        passagePoints: ['Forca di Presta'],
        departureAt: '2026-12-31T23:30',
        returnAt: '2027-01-01T00:15',
        completedAt: null,
        cancelled: false,
      }),
    ).toEqual({
      id: 1,
      destination: 'Monte Vettore',
      route: 'From Forca di Presta',
      passagePoints: ['Forca di Presta'],
      departureDate: '2026-12-31',
      departureTime: '23:30',
      returnDate: '2027-01-01',
      returnTime: '00:15',
      predefinedHikeId: 2,
      checkedInAt: null,
      completedAt: null,
      cancelled: false,
      partySize: null,
      partyMembers: [],
    });
  });

  // MH-22: the completion is an instant, passed through as it is.
  it('keeps when the hike was completed and whether it was cancelled', () => {
    const hike = {
      id: 1,
      hikerId: 7,
      predefinedHikeId: null,
      destination: 'Monte Vettore',
      route: 'From Forca di Presta',
      passagePoints: [],
      departureAt: '2026-12-31T08:00',
      returnAt: '2026-12-31T17:00',
    };
    expect(
      toRegisteredHike({ ...hike, completedAt: '2026-12-31T15:20:00.000Z', cancelled: false }),
    ).toMatchObject({ completedAt: '2026-12-31T15:20:00.000Z', cancelled: false });
    expect(
      toRegisteredHike({ ...hike, completedAt: '2026-12-30T18:00:00.000Z', cancelled: true }),
    ).toMatchObject({ completedAt: '2026-12-30T18:00:00.000Z', cancelled: true });
  });

  // MH-21: the check-in instant goes out as an ISO timestamp, null while nobody checked in.
  const base = {
    id: 1,
    hikerId: 7,
    predefinedHikeId: null,
    destination: 'Monte Vettore',
    route: 'From Forca di Presta',
    passagePoints: [],
    departureAt: '2026-11-28T08:00',
    returnAt: '2026-11-28T17:30',
    completedAt: null,
    cancelled: false,
  };

  it('returns the check-in time as an ISO timestamp', () => {
    const hike = { ...base, checkedInAt: new Date('2026-11-28T07:05:30.123Z') };
    expect(toRegisteredHike(hike).checkedInAt).toBe('2026-11-28T07:05:30.123Z');
  });

  it('returns a null check-in time when it is null', () => {
    expect(toRegisteredHike({ ...base, checkedInAt: null }).checkedInAt).toBeNull();
  });

  // MH-23: the party is always sent, null and empty when the hiker gave nothing.
  describe('party (MH-23)', () => {
    it('sends a null party size and no member for a hike without them', () => {
      expect(toRegisteredHike(base)).toMatchObject({ partySize: null, partyMembers: [] });
    });

    it('sends a null party size and no member when they are null or empty', () => {
      expect(toRegisteredHike({ ...base, partySize: null, partyMembers: [] })).toMatchObject({
        partySize: null,
        partyMembers: [],
      });
    });

    it('sends the party size and the members in their order, with only name and phone', () => {
      const partyMembers = [
        { name: 'Marco Bianchi', phone: '+39 333 999 8888' },
        { name: 'Luca Verdi', phone: null },
        { name: null, phone: '+39 347 000 1111' },
      ];
      // A member read with more columns than the contract: only name and phone go out.
      const stored = partyMembers.map((m, position) => ({ ...m, position }));
      const res = toRegisteredHike({ ...base, partySize: 4, partyMembers: stored });
      expect(res.partySize).toBe(4);
      expect(res.partyMembers).toEqual(partyMembers);
    });
  });
});
