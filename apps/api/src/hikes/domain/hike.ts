// A moment in the hut's local time, as 'YYYY-MM-DDTHH:MM' (hikeMoment in @mountain-hut/shared).
// Two moments compare as strings.
export type LocalMoment = string;

// MH-23: one of the other people of the party: first and last name, and the phone if known.
export interface PartyMember {
  firstName: string;
  lastName: string;
  phone: string | null;
}

// MH-23: the party of a hike, as given or changed by the hiker.
export interface HikeParty {
  // How many people take part, the hiker included; null when not given.
  partySize: number | null;
  // The other people the hiker gave, in their order.
  partyMembers: PartyMember[];
}

export interface NewHike {
  hikerId: number;
  predefinedHikeId: number | null;
  destination: string;
  route: string;
  passagePoints: string[];
  departureAt: LocalMoment;
  returnAt: LocalMoment;
  // MH-23: how many people take part, the hiker included; null when not given. Optional, like
  // the members, so the hikes built before MH-23 (test fixtures included) still type-check.
  partySize?: number | null;
  // MH-23: the other people the hiker gave, in their order; missing or empty when none.
  partyMembers?: PartyMember[];
}

export interface Hike extends NewHike {
  id: number;
  // MH-21: the instant of the check-in. Optional so the hikes built before MH-21 (test fixtures
  // included) still type-check; missing means not checked in.
  checkedInAt?: Date | null;
  // MH-22: when the hiker marked the hike as safely completed (ISO timestamp), null while open.
  completedAt: string | null;
  // MH-22: completed before its departure, so it never started.
  cancelled: boolean;
}

export interface HikeHikerContact {
  id: number;
  fullName: string;
  email: string | null;
  phone: string | null;
  emergencyContact: string | null;
}

export interface HikeWithHiker extends Hike {
  hiker: HikeHikerContact;
}

// MH-25: the hiker as the warden needs them in an emergency, with the notes of their profile.
export interface HikeEmergencyContact extends HikeHikerContact {
  notes: string | null;
}

export interface HikeWithEmergencyContact extends Hike {
  hiker: HikeEmergencyContact;
}
