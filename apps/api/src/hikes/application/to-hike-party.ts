import type { UpdateHikePartyData } from '@mountain-hut/shared';
import type { HikeParty } from '../domain/hike.js';

// MH-23: the party as the hiker sent it, as stored: no size is null, no members an empty list, a
// missing phone null (story clarifications).
export const toHikeParty = (input: UpdateHikePartyData): HikeParty => ({
  partySize: input.partySize ?? null,
  partyMembers: (input.partyMembers ?? []).map((m) => ({
    firstName: m.firstName,
    lastName: m.lastName,
    phone: m.phone ?? null,
  })),
});
