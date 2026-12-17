import { describe, expect, it } from 'vitest';
import type { PartyRequirement } from '@mountain-hut/shared';
import { bookingChanges, hasChanges } from './booking-changes.js';
import type { BookingSnapshot } from './booking-changes.js';

const vegan: PartyRequirement = { restrictions: ['VEGAN'], allergies: false, description: '' };
const nuts: PartyRequirement = { restrictions: [], allergies: true, description: 'nuts' };

const lunch = { date: '2026-12-19', startTime: '12:00', endTime: '13:30' };

const booking: BookingSnapshot = {
  slot: lunch,
  partySize: 4,
  tables: [{ tableNumber: 5, assignedSeats: 4 }],
  requirements: [vegan],
};

describe('bookingChanges (MH-14)', () => {
  it('finds nothing when the booking is the same', () => {
    const changes = bookingChanges(booking, { ...booking });
    expect(changes).toEqual({});
    expect(hasChanges(changes)).toBe(false);
  });

  it('finds a new party size, with the tables it needs', () => {
    const after = { ...booking, partySize: 5, tables: [{ tableNumber: 5, assignedSeats: 5 }] };
    expect(bookingChanges(booking, after)).toEqual({
      partySize: { before: 4, after: 5 },
      tables: { before: booking.tables, after: after.tables },
    });
  });

  it('finds the booking moved to another slot, of another day or time', () => {
    const dinner = { ...booking, slot: { ...lunch, startTime: '19:00', endTime: '21:00' } };
    const nextDay = { ...booking, slot: { ...lunch, date: '2026-12-20' } };
    expect(bookingChanges(booking, dinner)).toEqual({
      slot: { before: lunch, after: dinner.slot },
    });
    expect(Object.keys(bookingChanges(booking, nextDay))).toEqual(['slot']);
  });

  it('finds the party moved or split over other tables', () => {
    const moved = { ...booking, tables: [{ tableNumber: 2, assignedSeats: 4 }] };
    const split = {
      ...booking,
      tables: [
        { tableNumber: 5, assignedSeats: 3 },
        { tableNumber: 4, assignedSeats: 1 },
      ],
    };
    expect(bookingChanges(booking, moved)).toEqual({
      tables: { before: booking.tables, after: moved.tables },
    });
    expect(Object.keys(bookingChanges(booking, split))).toEqual(['tables']);
  });

  it('finds requirements added, removed or marked as an allergy', () => {
    const notAllergy = { ...nuts, allergies: false };
    expect(bookingChanges(booking, { ...booking, requirements: [vegan, nuts] })).toEqual({
      requirements: { before: [vegan], after: [vegan, nuts] },
    });
    expect(hasChanges(bookingChanges(booking, { ...booking, requirements: [] }))).toBe(true);
    expect(
      hasChanges(
        bookingChanges(
          { ...booking, requirements: [notAllergy] },
          { ...booking, requirements: [nuts] },
        ),
      ),
    ).toBe(true);
  });

  it('does not count a different order of tables or requirements as a change', () => {
    const glutenVegan: PartyRequirement = {
      restrictions: ['GLUTEN_FREE', 'VEGAN'],
      allergies: false,
      description: '',
    };
    const before: BookingSnapshot = {
      slot: lunch,
      partySize: 4,
      tables: [
        { tableNumber: 1, assignedSeats: 3 },
        { tableNumber: 4, assignedSeats: 1 },
      ],
      requirements: [glutenVegan, nuts],
    };
    const after: BookingSnapshot = {
      slot: { ...lunch },
      partySize: 4,
      tables: [
        { tableNumber: 4, assignedSeats: 1 },
        { tableNumber: 1, assignedSeats: 3 },
      ],
      requirements: [nuts, { ...glutenVegan, restrictions: ['VEGAN', 'GLUTEN_FREE'] }],
    };
    expect(bookingChanges(before, after)).toEqual({});
  });

  it('finds every part that changed at once', () => {
    const after: BookingSnapshot = {
      slot: { date: '2026-12-20', startTime: '19:00', endTime: '21:00' },
      partySize: 2,
      tables: [{ tableNumber: 3, assignedSeats: 2 }],
      requirements: [nuts],
    };
    expect(Object.keys(bookingChanges(booking, after))).toEqual([
      'slot',
      'partySize',
      'tables',
      'requirements',
    ]);
  });
});
