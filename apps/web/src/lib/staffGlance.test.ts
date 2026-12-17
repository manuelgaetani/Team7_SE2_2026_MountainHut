import { describe, expect, it } from 'vitest';
import type { RegisteredHike, SlotDetails } from '@mountain-hut/shared';
import type { Meal } from './meals.ts';
import { hikeGlance, isOverdue, mealsWithoutMenu, nextSlot } from './staffGlance.ts';

// "Now" is Thursday 10 December 2026, 16:20, hut local time.
const NOW = new Date(2026, 11, 10, 16, 20);
const at = (hours: number, minutes: number): Date => new Date(2026, 11, 10, hours, minutes);

const hike = (patch: Partial<RegisteredHike>): RegisteredHike => ({
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureDate: '2026-12-10',
  departureTime: '08:00',
  returnDate: '2026-12-10',
  returnTime: '18:00',
  predefinedHikeId: null,
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  ...patch,
});

const slot = (id: number, startTime: string, endTime: string): SlotDetails => ({
  id,
  date: '2026-12-10',
  startTime,
  endTime,
  tables: [{ tableNumber: 1, seats: 8 }],
  totalSeats: 8,
});

const meal = (startTime: string, endTime: string, withMenu: boolean): Meal => ({
  slotId: 1,
  date: '2026-12-10',
  startTime,
  endTime,
  menu: withMenu ? { text: 'Polenta', updatedAt: '2026-12-09T10:00:00.000Z', courses: null } : null,
});

describe('isOverdue', () => {
  // Expected back at 14:20: late from 16:20 (MH-24, 2 real hours).
  const back1420 = hike({ returnTime: '14:20' });

  it('is not late one minute before the 2 hours', () => {
    expect(isOverdue(back1420, at(16, 19))).toBe(false);
  });

  it('is late from the 2 hours on', () => {
    expect(isOverdue(back1420, at(16, 20))).toBe(true);
  });

  it('is not late just past the expected return', () => {
    expect(isOverdue(hike({ returnTime: '16:00' }), NOW)).toBe(false);
  });

  it('stays late on the next days while the hike is open', () => {
    expect(isOverdue(hike({ returnDate: '2026-12-07' }), NOW)).toBe(true);
  });

  it('is never late once completed', () => {
    const completed = hike({ returnTime: '10:00', completedAt: '2026-12-10T15:00:00.000Z' });
    expect(isOverdue(completed, NOW)).toBe(false);
  });
});

describe('hikeGlance', () => {
  it('is all zero without hikes', () => {
    expect(hikeGlance([], NOW)).toEqual({ out: 0, scheduledToday: 0, overdue: 0 });
  });

  it('counts out the started hikes of today the hiker has not closed yet', () => {
    const hikes = [
      hike({ id: 1, checkedInAt: '2026-12-10T07:05:00.000Z' }),
      hike({ id: 2 }),
      // Past its return, not yet late: still out.
      hike({ id: 3, returnTime: '16:00' }),
      // Left yesterday, back tomorrow: out today.
      hike({ id: 4, departureDate: '2026-12-09', returnDate: '2026-12-11' }),
      // Expected back yesterday and never closed: not a hike of today.
      hike({ id: 5, departureDate: '2026-12-09', returnDate: '2026-12-09' }),
      // Planned: leaves later today.
      hike({ id: 6, departureTime: '17:00', returnTime: '19:00' }),
      // Back (MH-22) or cancelled: not out.
      hike({ id: 7, completedAt: '2026-12-10T14:00:00.000Z' }),
      hike({ id: 8, completedAt: '2026-12-09T14:00:00.000Z', cancelled: true }),
    ];
    expect(hikeGlance(hikes, NOW).out).toBe(4);
  });

  it('counts the hikes leaving today, completed included, cancelled excluded', () => {
    const hikes = [
      hike({ id: 1 }),
      hike({ id: 2, completedAt: '2026-12-10T12:00:00.000Z' }),
      hike({ id: 3, completedAt: '2026-12-09T12:00:00.000Z', cancelled: true }),
      hike({ id: 4, departureDate: '2026-12-11', returnDate: '2026-12-11' }),
      hike({ id: 5, departureDate: '2026-12-09', returnDate: '2026-12-11' }),
    ];
    expect(hikeGlance(hikes, NOW).scheduledToday).toBe(2);
  });

  it('counts every overdue hike, whatever day it was expected back', () => {
    const hikes = [
      hike({ id: 1, returnTime: '12:00' }),
      // Overdue since yesterday and days ago: still overdue until the hike is closed.
      hike({ id: 2, departureDate: '2026-12-08', returnDate: '2026-12-09' }),
      hike({ id: 3, departureDate: '2026-12-01', returnDate: '2026-12-05' }),
      // Late but not yet 2 hours past the return: not overdue.
      hike({ id: 4, returnTime: '15:00' }),
      // Closed by the hiker (MH-22), even long after the return: not overdue.
      hike({ id: 5, returnDate: '2026-12-09', completedAt: '2026-12-10T09:00:00.000Z' }),
      hike({
        id: 6,
        returnDate: '2026-12-09',
        completedAt: '2026-12-09T09:00:00.000Z',
        cancelled: true,
      }),
    ];
    expect(hikeGlance(hikes, NOW).overdue).toBe(3);
  });
});

describe('nextSlot', () => {
  const slots = [slot(1, '12:00', '14:30'), slot(2, '18:00', '20:30')];

  it('is the slot under way', () => {
    expect(nextSlot(slots, at(13, 0))?.id).toBe(1);
  });

  it('skips the slots already over', () => {
    expect(nextSlot(slots, NOW)?.id).toBe(2);
  });

  it('moves on at the end time of a slot', () => {
    expect(nextSlot(slots, at(14, 30))?.id).toBe(2);
  });

  it('is null once the service is over or without slots', () => {
    expect(nextSlot(slots, at(20, 30))).toBeNull();
    expect(nextSlot([], NOW)).toBeNull();
  });
});

describe('mealsWithoutMenu', () => {
  it('keeps the meals still to start that have no menu', () => {
    const meals = [
      meal('12:00', '14:30', false),
      meal('18:00', '20:30', false),
      meal('19:00', '21:00', true),
    ];
    expect(mealsWithoutMenu(meals, NOW).map((m) => m.startTime)).toEqual(['18:00']);
  });

  it('drops a meal from its start on', () => {
    expect(mealsWithoutMenu([meal('16:20', '18:00', false)], NOW)).toEqual([]);
  });
});
