import { z } from 'zod';
import { registerSchema } from './auth.js';
import { MAX_DB_INT, localDateSchema, localTimeSchema } from './primitives.js';

// MH-20: a hiker registers a planned hike before departure, so the hut knows where to look if
// they do not come back. What a hike holds comes from course issues #49 and #51.

export const MAX_HIKE_DESTINATION_LENGTH = 100;
export const MAX_HIKE_ROUTE_LENGTH = 500;
export const MAX_HIKE_PASSAGE_POINT_LENGTH = 100;
export const MAX_HIKE_PASSAGE_POINTS = 10;
// MH-23: the party size counts the registering hiker, the members are the other people.
export const MAX_HIKE_PARTY_SIZE = 20;
export const MAX_HIKE_PARTY_MEMBERS = MAX_HIKE_PARTY_SIZE - 1;
// The most characters of the first name, and of the last name, of a member.
export const MAX_HIKE_MEMBER_NAME_LENGTH = 100;

const hasNoNulByte = (s: string): boolean => !s.includes('\u0000');

const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`)
    .refine(hasNoNulByte, `${label} contains an invalid character`);

// Local date and time of the hut as one sortable string, e.g. "2026-11-25T08:30".
export const hikeMoment = (date: string, time: string): string => `${date}T${time}`;

// MH-23: a first or last name, with a letter at least, as the full name of an account.
const memberName = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(
      MAX_HIKE_MEMBER_NAME_LENGTH,
      `${label} must be at most ${MAX_HIKE_MEMBER_NAME_LENGTH} characters`,
    )
    .regex(/\p{L}/u, `${label} must contain a letter`)
    .refine(hasNoNulByte, `${label} contains an invalid character`);

// MH-23 (story clarification): the hiker may give only some of the members, but each member given
// has a first name and a last name; the phone is optional.
const partyMemberSchema = z.object({
  firstName: memberName('First name'),
  lastName: memberName('Last name'),
  phone: registerSchema.shape.phone.optional(),
});

// MH-23: the party of a hike, given when it is registered and changed until its departure. Both
// fields are optional and independent: members can be given without the party size.
const partyShape = {
  partySize: z.number().int().min(1).max(MAX_HIKE_PARTY_SIZE).optional(),
  partyMembers: z.array(partyMemberSchema).max(MAX_HIKE_PARTY_MEMBERS).optional(),
};
type PartyFields = { partySize?: number; partyMembers?: unknown[] };
// The party size counts the registering hiker: the members are at most partySize - 1.
const partyFits = (p: PartyFields): boolean =>
  p.partySize === undefined || (p.partyMembers?.length ?? 0) < p.partySize;
const tooManyMembers = {
  message: 'There are more members than the party size allows',
  path: ['partyMembers'],
};

export const registerHikeSchema = z
  .object({
    destination: text(MAX_HIKE_DESTINATION_LENGTH, 'Destination'),
    route: text(MAX_HIKE_ROUTE_LENGTH, 'Route'),
    // Optional intermediate points, in the order they are passed.
    passagePoints: z
      .array(text(MAX_HIKE_PASSAGE_POINT_LENGTH, 'Passage point'))
      .max(MAX_HIKE_PASSAGE_POINTS, `At most ${MAX_HIKE_PASSAGE_POINTS} passage points`)
      .default([]),
    departureDate: localDateSchema,
    departureTime: localTimeSchema,
    returnDate: localDateSchema,
    returnTime: localTimeSchema,
    // The hike of the hut's list the hiker started from, if any. The fields above are still
    // required: the hiker may have changed them.
    predefinedHikeId: z.number().int().positive().max(MAX_DB_INT).optional(),
    ...partyShape,
  })
  .refine(
    (h) => hikeMoment(h.returnDate, h.returnTime) > hikeMoment(h.departureDate, h.departureTime),
    {
      message: 'The expected return must be after the planned departure',
      path: ['returnTime'],
    },
  )
  .refine(partyFits, tooManyMembers);
export type RegisterHikeInput = z.input<typeof registerHikeSchema>;
export type RegisterHikeData = z.output<typeof registerHikeSchema>;

// MH-23 (story clarification): the party can be given or changed until the hike starts. The body
// replaces the whole party: a field left out is no longer given (no size, no members).
export const updateHikePartySchema = z.object(partyShape).refine(partyFits, tooManyMembers);
export type UpdateHikePartyInput = z.input<typeof updateHikePartySchema>;
export type UpdateHikePartyData = z.output<typeof updateHikePartySchema>;

// A hike of the hut's list: the hiker picks one to fill the form (issue #49).
export interface PredefinedHike {
  id: number;
  destination: string;
  route: string;
  passagePoints: string[];
}

// MH-23: one of the other people of the party, as stored.
export interface HikePartyMember {
  firstName: string;
  lastName: string;
  phone: string | null;
}

// A registered hike. Dates and times are in the hut's local time.
export interface RegisteredHike {
  id: number;
  destination: string;
  route: string;
  passagePoints: string[];
  departureDate: string;
  departureTime: string;
  returnDate: string;
  returnTime: string;
  predefinedHikeId: number | null;
  // MH-21: when the hiker or the staff confirmed the departure (ISO timestamp). Missing or null
  // while nobody checked in.
  checkedInAt?: string | null;
  // MH-22: when the hiker marked the hike as safely completed (ISO timestamp), null while the hike
  // is still open. A hike completed before its departure has been cancelled (cancelled is true).
  completedAt: string | null;
  cancelled: boolean;
  // MH-23: missing or null/empty when the hiker gave nothing.
  partySize?: number | null;
  partyMembers?: HikePartyMember[];
}

// Who registered a hike, as the staff need it to reach them or their contact person.
export interface HikeHiker {
  id: number;
  fullName: string;
  email: string | null;
  phone: string | null;
  emergencyContact: string | null;
}

// A registered hike seen by the hut staff, with its hiker.
export interface StaffHike extends RegisteredHike {
  hiker: HikeHiker;
}

// MH-25: the hiker who registered an overdue hike, as the warden needs them in an emergency:
// also the notes of their profile.
export interface EmergencyHiker extends HikeHiker {
  notes: string | null;
}

// MH-25: everything the warden needs about an overdue hike to organise a rescue: the route, the
// party and every way to reach the people in it. Party size and members are always sent.
export interface HikeEmergency extends RegisteredHike {
  partySize: number | null;
  partyMembers: HikePartyMember[];
  hiker: EmergencyHiker;
  // The expected return as a real instant (ISO timestamp), so the time since then can be
  // counted wherever the warden is.
  expectedReturnAt: string;
}
