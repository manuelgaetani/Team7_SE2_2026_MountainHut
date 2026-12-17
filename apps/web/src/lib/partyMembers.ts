import { MAX_HIKE_MEMBER_NAME_LENGTH, type HikePartyMember } from '@mountain-hut/shared';

// MH-23: the party of a hike as the forms edit it (rows of the PartyMembersEditor) and as the API
// takes it. Shared by the registration of a hike and by the change of its party (R5). The types
// of the rows live here, not in the editor, so that lib depends on no component.

// One row of the PartyMembersEditor: the key stays the same while the other rows come and go.
export interface PartyMemberDraft {
  key: number;
  firstName: string;
  lastName: string;
  phone: string;
}

export type PartyMemberField = 'firstName' | 'lastName' | 'phone';
export type PartyMemberErrors = Partial<Record<number, Partial<Record<PartyMemberField, string>>>>;

const MEMBER_FIRST_NAME_EMPTY = 'Enter the first name, or remove this member.';
const MEMBER_LAST_NAME_EMPTY = 'Enter the last name, or remove this member.';
const MEMBER_NAME = `Use letters, at most ${MAX_HIKE_MEMBER_NAME_LENGTH} characters.`;
const MEMBER_PHONE = 'Enter a phone number with 7-15 digits (digits, spaces, dashes).';

const FIELDS: readonly PartyMemberField[] = ['firstName', 'lastName', 'phone'];

// The name of a party member as people read it, empty while no name is typed.
export const memberFullName = ({
  firstName,
  lastName,
}: {
  firstName: string;
  lastName: string;
}): string => [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');

// The stored members as rows of the editor, numbered from 1 in their order.
export const toMemberDrafts = (members: readonly HikePartyMember[]): PartyMemberDraft[] =>
  members.map((m, i) => ({
    key: i + 1,
    firstName: m.firstName,
    lastName: m.lastName,
    phone: m.phone ?? '',
  }));

// Both names are always sent, so that a missing one is reported next to its field; the phone
// only when typed.
const toMember = ({ firstName, lastName, phone }: PartyMemberDraft) => ({
  firstName: firstName.trim(),
  lastName: lastName.trim(),
  ...(phone.trim() ? { phone: phone.trim() } : {}),
});

// The party fields of a request body: only what is given. With neither, the body has no party.
export const partyInput = (partySize: number | null, rows: readonly PartyMemberDraft[]) => ({
  ...(partySize === null ? {} : { partySize }),
  ...(rows.length === 0 ? {} : { partyMembers: rows.map(toMember) }),
});

// True when the rows hold the same members as stored, in the same order (spaces aside).
export function sameMembers(
  rows: readonly PartyMemberDraft[],
  stored: readonly HikePartyMember[],
): boolean {
  const key = (m: { firstName: string; lastName: string; phone: string | null }) =>
    [m.firstName.trim(), m.lastName.trim(), (m.phone ?? '').trim()].join('\u0000');
  return rows.length === stored.length && rows.every((r, i) => key(r) === key(stored[i]));
}

// The message of a name of a member: missing, or present but not valid.
const nameError = (value: string, empty: string): string => (value.trim() ? MEMBER_NAME : empty);

interface Issue {
  readonly path: readonly PropertyKey[];
}

// The errors of the members, keyed by row, from the issues of a schema with `partyMembers` at the
// top (registerHikeSchema, updateHikePartySchema). Other issues are left to the caller.
export function memberErrors(
  issues: readonly Issue[],
  rows: readonly PartyMemberDraft[],
): PartyMemberErrors {
  const found: PartyMemberErrors = {};
  for (const { path } of issues) {
    const [field, index, detail] = path;
    if (field !== 'partyMembers' || typeof index !== 'number' || !rows[index]) continue;
    const row = rows[index];
    const errors = (found[row.key] ??= {});
    if (detail === 'phone') errors.phone ??= MEMBER_PHONE;
    else if (detail === 'firstName')
      errors.firstName ??= nameError(row.firstName, MEMBER_FIRST_NAME_EMPTY);
    else if (detail === 'lastName')
      errors.lastName ??= nameError(row.lastName, MEMBER_LAST_NAME_EMPTY);
  }
  return found;
}

// The ids of the fields with an error, in the order of the form: the first one takes the focus.
export const memberErrorIds = (
  rows: readonly PartyMemberDraft[],
  errors: PartyMemberErrors,
): string[] =>
  rows.flatMap((row) => {
    const field = FIELDS.find((f) => errors[row.key]?.[f]);
    return field ? [`party-member-${field}-${row.key}`] : [];
  });
