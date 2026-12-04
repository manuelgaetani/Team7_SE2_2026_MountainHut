// A moment in the hut's local time, as 'YYYY-MM-DDTHH:MM' (hikeMoment in @mountain-hut/shared).
// Two moments compare as strings.
export type LocalMoment = string;

export interface NewHike {
  hikerId: number;
  predefinedHikeId: number | null;
  destination: string;
  route: string;
  passagePoints: string[];
  departureAt: LocalMoment;
  returnAt: LocalMoment;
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
