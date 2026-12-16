import { describe, expect, it } from 'vitest';
import { decideStaffChange } from './staff-change-policy.js';
import type { StaffChangeRequest } from './staff-change-policy.js';

// MH-13: the tables of a reservation changed by the staff. The staff cannot move people to other
// tables: only the MH-01 algorithm seats the party again, when its slot or its size changes.

const NOW = new Date('2026-12-10T10:00:00.000Z');
const at = (tableNumber: number, assignedSeats: number) => ({ tableNumber, assignedSeats });
const free = (tableNumber: number, freeSeats: number) => ({ tableNumber, freeSeats });

// A party of 4 at table 3 (6 seats); the free seats already count its own 4 seats as free.
const base: StaffChangeRequest = {
  startsAt: new Date('2026-12-10T10:30:00.000Z'),
  now: NOW,
  partySize: 4,
  current: [at(3, 4)],
  free: [free(1, 2), free(2, 4), free(3, 6)],
};
const decide = (change: Partial<StaffChangeRequest>) => decideStaffChange({ ...base, ...change });

describe('decideStaffChange', () => {
  describe('time limit: the start of the slot only', () => {
    it.each([
      ['1 ms before the start', new Date(NOW.getTime() + 1), true],
      ['exactly at the start', NOW, false],
      ['after the start', new Date(NOW.getTime() - 60_000), false],
    ])('%s', (_case, startsAt, ok) => {
      const decision = decide({ startsAt });
      expect(decision.ok).toBe(ok);
      if (!ok) expect(decision).toEqual({ ok: false, reason: 'SLOT_STARTED' });
    });

    it('checks the time before the seats', () => {
      expect(decide({ startsAt: NOW, partySize: 99 })).toEqual({
        ok: false,
        reason: 'SLOT_STARTED',
      });
    });
  });

  describe('a new slot (clarification: the time slot can change)', () => {
    const newStartsAt = new Date('2026-12-11T11:00:00.000Z');

    it.each([
      ['1 ms before the start', new Date(NOW.getTime() + 1), true],
      ['exactly at the start', NOW, false],
      ['after the start', new Date(NOW.getTime() - 60_000), false],
    ])('%s of the new slot', (_case, start, ok) => {
      const decision = decide({ newStartsAt: start });
      expect(decision.ok).toBe(ok);
      if (!ok) expect(decision).toEqual({ ok: false, reason: 'NEW_SLOT_STARTED' });
    });

    it('checks the current slot first: no late change, not even to a later slot', () => {
      expect(decide({ startsAt: NOW, newStartsAt })).toEqual({
        ok: false,
        reason: 'SLOT_STARTED',
      });
    });

    it('seats the party again with MH-01 even when its size does not change', () => {
      expect(decide({ newStartsAt })).toEqual({ ok: true, tables: [at(2, 4)] });
    });

    it('refuses a new slot without enough free seats', () => {
      expect(decide({ newStartsAt, free: [free(1, 3)] })).toEqual({
        ok: false,
        reason: 'NOT_ENOUGH_SEATS',
      });
    });
  });

  describe('nobody added or removed: the party stays where it is', () => {
    it('keeps the table, even when a smaller one would fit', () => {
      expect(decide({})).toEqual({ ok: true, tables: [at(3, 4)] });
    });

    it('keeps a split party on its tables', () => {
      const current = [at(1, 2), at(2, 2)];
      expect(decide({ current })).toEqual({ ok: true, tables: current });
    });

    it('seats a party without tables with the MH-01 algorithm', () => {
      expect(decide({ current: [] })).toEqual({ ok: true, tables: [at(2, 4)] });
    });
  });

  describe('people added or removed: the usual MH-01 algorithm', () => {
    it('moves a smaller party to the smallest table that fits it', () => {
      expect(decide({ partySize: 2 })).toEqual({ ok: true, tables: [at(1, 2)] });
    });

    it('seats a larger party again even when it still fits at its table', () => {
      expect(decide({ current: [at(3, 3)] })).toEqual({ ok: true, tables: [at(2, 4)] });
    });

    it('brings a split party together at one table when one is enough', () => {
      expect(decide({ partySize: 5, current: [at(1, 2), at(2, 2)] })).toEqual({
        ok: true,
        tables: [at(3, 5)],
      });
    });

    it('splits a party that no table can hold', () => {
      const decision = decide({ partySize: 10 });
      expect(decision.ok).toBe(true);
      if (decision.ok) {
        expect(decision.tables.reduce((sum, t) => sum + t.assignedSeats, 0)).toBe(10);
      }
    });

    it('uses every free seat of the slot', () => {
      expect(decide({ partySize: 12 }).ok).toBe(true);
    });

    it('refuses one person more than the free seats', () => {
      expect(decide({ partySize: 13 })).toEqual({ ok: false, reason: 'NOT_ENOUGH_SEATS' });
    });
  });
});
