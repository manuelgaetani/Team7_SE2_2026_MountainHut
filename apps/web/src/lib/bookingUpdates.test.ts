import { describe, expect, it } from 'vitest';
import type { BookingUpdate, BookingUpdateChanges } from '@mountain-hut/shared';
import { changedDetails, updatesMessage } from './bookingUpdates.ts';

// Booking 7, Thursday 17 December 2026 at 20:00, changed by the hut.
const update = (changes: BookingUpdateChanges, bookingId = 7): BookingUpdate => ({
  id: 12,
  changedBy: 'STAFF',
  createdAt: '2026-12-17T15:48:00.000Z',
  booking: { id: bookingId, date: '2026-12-17', startTime: '20:00', endTime: '21:30' },
  changes,
});

describe('changedDetails (MH-14)', () => {
  it('names the tables, with the people of each when the party is split', () => {
    const details = changedDetails(
      update({
        partySize: { before: 4, after: 7 },
        tables: {
          before: [{ tableNumber: 3, assignedSeats: 4 }],
          after: [
            { tableNumber: 1, assignedSeats: 1 },
            { tableNumber: 5, assignedSeats: 6 },
          ],
        },
      }),
    );
    expect(details).toEqual([
      { label: 'People', before: ['4'], after: ['7'] },
      {
        label: 'Tables',
        before: ['Table 3'],
        after: ['Table 1 (1 person)', 'Table 5 (6 people)'],
      },
    ]);
  });

  it('says "Table" for one table on both sides', () => {
    const [detail] = changedDetails(
      update({
        tables: {
          before: [{ tableNumber: 3, assignedSeats: 4 }],
          after: [{ tableNumber: 5, assignedSeats: 4 }],
        },
      }),
    );
    expect(detail).toEqual({ label: 'Table', before: ['Table 3'], after: ['Table 5'] });
  });

  it('leaves out the same table with more people: the people say it', () => {
    const details = changedDetails(
      update({
        partySize: { before: 4, after: 6 },
        tables: {
          before: [{ tableNumber: 2, assignedSeats: 4 }],
          after: [{ tableNumber: 2, assignedSeats: 6 }],
        },
      }),
    );
    expect(details.map((d) => d.label)).toEqual(['People']);
  });

  it('shows the time only when the day stays the same', () => {
    const details = changedDetails(
      update({
        slot: {
          before: { date: '2026-12-17', startTime: '12:00', endTime: '13:30' },
          after: { date: '2026-12-17', startTime: '20:00', endTime: '21:30' },
        },
      }),
    );
    expect(details).toEqual([{ label: 'Time', before: ['12:00–13:30'], after: ['20:00–21:30'] }]);
  });

  it('leaves the dietary requirements to their own list', () => {
    expect(changedDetails(update({ requirements: { before: [], after: [] } }))).toEqual([]);
  });
});

describe('updatesMessage (MH-14)', () => {
  it('names the day of one booking, however many changes it had', () => {
    expect(updatesMessage([update({}), update({})])).toBe(
      'Your booking of Thursday 17 December has been changed.',
    );
  });

  it('counts the bookings when they are more than one', () => {
    expect(updatesMessage([update({}, 7), update({}, 8)])).toBe(
      '2 of your bookings have been changed.',
    );
  });
});
