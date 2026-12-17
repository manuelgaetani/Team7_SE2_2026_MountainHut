import { describe, expect, it } from 'vitest';
import type { BookingUpdate } from '@mountain-hut/shared';
import { changedDetails, updatesMessage } from './bookingUpdates.ts';

// MH-14: what changed in a booking and the toast, as the hiker reads them.

const lunch = { date: '2026-12-19', startTime: '12:00', endTime: '13:30' };

const update = (changes: BookingUpdate['changes'], patch: Partial<BookingUpdate> = {}) => ({
  id: 12,
  changedBy: 'STAFF' as const,
  createdAt: '2026-12-17T09:42:00.000Z',
  booking: { id: 7, ...lunch },
  changes,
  ...patch,
});

describe('changedDetails', () => {
  it('shows a new slot as a date and a time', () => {
    const dinner = { date: '2026-12-20', startTime: '19:00', endTime: '21:00' };
    expect(changedDetails(update({ slot: { before: lunch, after: dinner } }))).toEqual([
      { label: 'Date', before: ['Sat 19 Dec'], after: ['Sun 20 Dec'] },
      { label: 'Time', before: ['12:00–13:30'], after: ['19:00–21:00'] },
    ]);
  });

  it('leaves out the date when only the time changed', () => {
    const dinner = { ...lunch, startTime: '19:00', endTime: '21:00' };
    expect(
      changedDetails(update({ slot: { before: lunch, after: dinner } })).map((d) => d.label),
    ).toEqual(['Time']);
  });

  // Each table is a part of its own: the card wraps between tables, never inside one.
  it('shows the people and the tables, with their people when the party is split', () => {
    expect(
      changedDetails(
        update({
          partySize: { before: 4, after: 5 },
          tables: {
            before: [{ tableNumber: 2, assignedSeats: 4 }],
            after: [
              { tableNumber: 1, assignedSeats: 4 },
              { tableNumber: 3, assignedSeats: 1 },
            ],
          },
        }),
      ),
    ).toEqual([
      { label: 'People', before: ['4'], after: ['5'] },
      { label: 'Tables', before: ['Table 2'], after: ['Table 1 (4 people)', 'Table 3 (1 person)'] },
    ]);
  });

  it('shows only the people when the party stays at the same table', () => {
    expect(
      changedDetails(
        update({
          partySize: { before: 4, after: 6 },
          tables: {
            before: [{ tableNumber: 2, assignedSeats: 4 }],
            after: [{ tableNumber: 2, assignedSeats: 6 }],
          },
        }),
      ),
    ).toEqual([{ label: 'People', before: ['4'], after: ['6'] }]);
  });

  it('names one table with "Table" on both sides', () => {
    expect(
      changedDetails(
        update({
          tables: {
            before: [{ tableNumber: 3, assignedSeats: 4 }],
            after: [{ tableNumber: 5, assignedSeats: 4 }],
          },
        }),
      ),
    ).toEqual([{ label: 'Table', before: ['Table 3'], after: ['Table 5'] }]);
  });

  it('leaves the requirements to the card', () => {
    const vegan = { restrictions: ['VEGAN' as const], allergies: false, description: '' };
    expect(changedDetails(update({ requirements: { before: [], after: [vegan] } }))).toEqual([]);
  });
});

describe('updatesMessage', () => {
  it('names the day of one booking, also with several changes of it', () => {
    const changes = { partySize: { before: 4, after: 5 } };
    expect(updatesMessage([update(changes), update(changes, { id: 13 })])).toBe(
      'Your booking of Saturday 19 December has been changed.',
    );
  });

  it('counts several bookings', () => {
    const changes = { partySize: { before: 4, after: 5 } };
    const other = update(changes, { id: 13, booking: { id: 8, ...lunch } });
    expect(updatesMessage([update(changes), other])).toBe('2 of your bookings have been changed.');
  });
});
