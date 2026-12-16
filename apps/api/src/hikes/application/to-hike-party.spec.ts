import { describe, expect, it } from 'vitest';
import { toHikeParty } from './to-hike-party.js';

// MH-23: the party sent by the hiker, as stored by RegisterHike and UpdateHikeParty.

describe('toHikeParty', () => {
  it('stores no size as null and no members as an empty list', () => {
    expect(toHikeParty({})).toEqual({ partySize: null, partyMembers: [] });
  });

  it('keeps the size and the members in their order, a missing phone as null', () => {
    expect(
      toHikeParty({
        partySize: 3,
        partyMembers: [
          { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
          { firstName: 'Luca', lastName: 'Verdi' },
        ],
      }),
    ).toEqual({
      partySize: 3,
      partyMembers: [
        { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' },
        { firstName: 'Luca', lastName: 'Verdi', phone: null },
      ],
    });
  });

  it('keeps an empty list of members and a size of one', () => {
    expect(toHikeParty({ partySize: 1, partyMembers: [] })).toEqual({
      partySize: 1,
      partyMembers: [],
    });
  });

  it('copies only the names and the phone of each member', () => {
    const member = { firstName: 'Luca', lastName: 'Verdi', phone: '3470001111', extra: true };
    expect(toHikeParty({ partyMembers: [member] }).partyMembers).toEqual([
      { firstName: 'Luca', lastName: 'Verdi', phone: '3470001111' },
    ]);
  });
});
