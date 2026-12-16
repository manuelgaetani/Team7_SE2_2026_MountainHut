import { describe, expect, it } from 'vitest';
import { MAX_REQUIREMENTS_COUNT, type DietaryCode } from './bookings.js';
import { MAX_DB_INT } from './primitives.js';
import { changeStaffBookingSchema } from './staff-bookings.js';

// MH-13: what an employee can change in a reservation: slot, people and requirements, not the tables.

const need = (description: string, allergies = false) => ({
  restrictions: [] as DietaryCode[],
  allergies,
  description,
});
const at = (tableNumber: number, assignedSeats: number) => ({ tableNumber, assignedSeats });

describe('changeStaffBookingSchema (Black-box)', () => {
  describe('Equivalence Partitioning: valid changes', () => {
    it.each([
      ['only the slot (clarification: the time slot can change)', { slotId: 9 }],
      ['only the party size (people added)', { partySize: 6 }],
      ['only the requirements', { requirements: [need('1 nut allergy', true)] }],
      ['an empty list, which removes the requirements', { requirements: [] }],
      ['all of them', { slotId: 9, partySize: 3, requirements: [need('vegan')] }],
    ])('accepts %s', (_case, body) => {
      const res = changeStaffBookingSchema.safeParse(body);
      expect(res.success).toBe(true);
      expect(res.data).toEqual(body);
    });

    it('fills the listed needs of a requirement sent by an older client', () => {
      const res = changeStaffBookingSchema.parse({
        requirements: [{ allergies: false, description: '2 vegetarians' }],
      });
      expect(res.requirements).toEqual([need('2 vegetarians')]);
    });

    it('drops tables placed by hand (clarification)', () => {
      const body = { partySize: 2, tables: [at(1, 2)] };
      expect(changeStaffBookingSchema.parse(body)).toEqual({ partySize: 2 });
    });
  });

  describe('Equivalence Partitioning: invalid changes', () => {
    it.each([
      ['an empty body', {}],
      ['only tables placed by hand (clarification)', { tables: [at(1, 2)] }],
      ['a slot id of 0', { slotId: 0 }],
      ['a negative slot id', { slotId: -1 }],
      ['a decimal slot id', { slotId: 1.5 }],
      ['a slot id as text', { slotId: '9' }],
      ['a party of 0', { partySize: 0 }],
      ['a negative party', { partySize: -1 }],
      ['a decimal party', { partySize: 2.5 }],
      ['a party as text', { partySize: '4' }],
      ['requirements as free text', { requirements: 'no nuts' }],
      ['a requirement without any need', { requirements: [need('')] }],
    ])('rejects %s', (_case, body) => {
      expect(changeStaffBookingSchema.safeParse(body).success).toBe(false);
    });

    it('explains an empty change', () => {
      const res = changeStaffBookingSchema.safeParse({ tables: [at(1, 2)] });
      expect(res.error?.issues[0]?.message).toBe(
        'At least one field (slotId, partySize, requirements) must be provided',
      );
    });
  });

  describe('Boundary Values', () => {
    it.each([
      ['slot id 1', { slotId: 1 }, true],
      ['slot id MAX_DB_INT', { slotId: MAX_DB_INT }, true],
      ['slot id MAX_DB_INT + 1', { slotId: MAX_DB_INT + 1 }, false],
      ['party size 1', { partySize: 1 }, true],
      ['party size MAX_DB_INT', { partySize: MAX_DB_INT }, true],
      ['party size MAX_DB_INT + 1', { partySize: MAX_DB_INT + 1 }, false],
      [
        `${MAX_REQUIREMENTS_COUNT} requirements`,
        { requirements: Array.from({ length: MAX_REQUIREMENTS_COUNT }, () => need('vegan')) },
        true,
      ],
      [
        `${MAX_REQUIREMENTS_COUNT + 1} requirements`,
        { requirements: Array.from({ length: MAX_REQUIREMENTS_COUNT + 1 }, () => need('vegan')) },
        false,
      ],
    ])('%s', (_case, body, valid) => {
      expect(changeStaffBookingSchema.safeParse(body).success).toBe(valid);
    });
  });
});
