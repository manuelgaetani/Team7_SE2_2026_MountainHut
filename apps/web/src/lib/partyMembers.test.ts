import { describe, expect, it } from 'vitest';
import {
  memberErrorIds,
  memberErrors,
  memberFullName,
  partyInput,
  sameMembers,
  toMemberDrafts,
} from './partyMembers.ts';

// MH-23 R2: a member has a first name and a last name; the recap and the questions show both.
describe('memberFullName (MH-23)', () => {
  it.each([
    ['both names', 'Marco', 'Bianchi', 'Marco Bianchi'],
    ['the names trimmed', '  Marco ', ' Bianchi  ', 'Marco Bianchi'],
    ['the first name alone', 'Marco', '', 'Marco'],
    ['the last name alone', '', 'Bianchi', 'Bianchi'],
    ['nothing when no name is typed', '', '', ''],
    ['nothing when the names are only spaces', '   ', ' ', ''],
  ])('gives %s', (_case, firstName, lastName, expected) => {
    expect(memberFullName({ firstName, lastName })).toBe(expected);
  });
});

// MH-23 R2, R5: the rows of the editor to and from the API.
describe('party rows (MH-23)', () => {
  const row = (key: number, firstName: string, lastName: string, phone = '') => ({
    key,
    firstName,
    lastName,
    phone,
  });

  it('turns the stored members into rows numbered from 1, a missing phone empty', () => {
    expect(
      toMemberDrafts([
        { firstName: 'Marco', lastName: 'Bianchi', phone: '3330001111' },
        { firstName: 'Luca', lastName: 'Verdi', phone: null },
      ]),
    ).toEqual([row(1, 'Marco', 'Bianchi', '3330001111'), row(2, 'Luca', 'Verdi')]);
  });

  describe('partyInput', () => {
    it('sends nothing when neither the size nor the members are given', () => {
      expect(partyInput(null, [])).toEqual({});
    });

    it('sends the size alone', () => {
      expect(partyInput(2, [])).toEqual({ partySize: 2 });
    });

    it('sends the members trimmed, both names always, the phone only when typed', () => {
      expect(partyInput(null, [row(1, ' Marco ', ' Bianchi', ' 333 '), row(2, '', '  ')])).toEqual({
        partyMembers: [
          { firstName: 'Marco', lastName: 'Bianchi', phone: '333' },
          { firstName: '', lastName: '' },
        ],
      });
    });
  });

  describe('sameMembers', () => {
    const stored = [
      { firstName: 'Marco', lastName: 'Bianchi', phone: '333' },
      { firstName: 'Luca', lastName: 'Verdi', phone: null },
    ];

    it('is true for the same members, spaces aside, an empty phone as no phone', () => {
      expect(
        sameMembers([row(1, 'Marco ', 'Bianchi', ' 333'), row(2, 'Luca', 'Verdi')], stored),
      ).toBe(true);
    });

    it.each([
      ['one member less', [row(1, 'Marco', 'Bianchi', '333')]],
      ['another order', [row(2, 'Luca', 'Verdi'), row(1, 'Marco', 'Bianchi', '333')]],
      ['another name', [row(1, 'Marco', 'Rossi', '333'), row(2, 'Luca', 'Verdi')]],
      ['a phone added', [row(1, 'Marco', 'Bianchi', '333'), row(2, 'Luca', 'Verdi', '444')]],
    ])('is false with %s', (_c, rows) => {
      expect(sameMembers(rows, stored)).toBe(false);
    });
  });

  describe('memberErrors and memberErrorIds', () => {
    const rows = [row(4, 'Marco', ''), row(7, '12', 'Verdi', 'abc')];
    const issues = [
      { path: ['partyMembers', 0, 'lastName'] },
      { path: ['partyMembers', 1, 'firstName'] },
      { path: ['partyMembers', 1, 'phone'] },
      { path: ['partyMembers', 1, 'phone'] }, // a second rule of the same field: one message
      { path: ['partySize'] }, // not about a member: left to the caller
      { path: ['partyMembers'] }, // the whole list (too many members): no row of its own
      { path: ['partyMembers', 9, 'firstName'] }, // a row that is not there
    ];

    it('gives each row its messages, keyed by row: missing or not valid', () => {
      expect(memberErrors(issues, rows)).toEqual({
        4: { lastName: 'Enter the last name, or remove this member.' },
        7: {
          firstName: 'Use letters, at most 100 characters.',
          phone: 'Enter a phone number with 7-15 digits (digits, spaces, dashes).',
        },
      });
    });

    it('says the first name is missing when it is empty', () => {
      expect(
        memberErrors([{ path: ['partyMembers', 0, 'firstName'] }], [row(1, ' ', 'X')]),
      ).toEqual({
        1: { firstName: 'Enter the first name, or remove this member.' },
      });
    });

    it('lists the first wrong field of each row, in the order of the form', () => {
      expect(memberErrorIds(rows, memberErrors(issues, rows))).toEqual([
        'party-member-lastName-4',
        'party-member-firstName-7',
      ]);
    });

    it('opens the row of an issue on another detail of a member, with no message', () => {
      // No such rule today: the form shows nothing rather than a wrong message.
      expect(memberErrors([{ path: ['partyMembers', 0, 'nickname'] }], rows)).toEqual({ 4: {} });
      expect(memberErrorIds(rows, { 4: {} })).toEqual([]);
    });

    it('lists nothing without errors', () => {
      expect(memberErrorIds(rows, {})).toEqual([]);
    });
  });
});
