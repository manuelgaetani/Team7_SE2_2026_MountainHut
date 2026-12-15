import { describe, expect, it } from 'vitest';
import { memberFullName } from './partyMembers.ts';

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
