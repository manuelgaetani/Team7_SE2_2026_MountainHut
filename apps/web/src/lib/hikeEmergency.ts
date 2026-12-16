import type { HikeEmergency, HikePartyMember } from '@mountain-hut/shared';
import { dateFull, fromIsoDate } from './dates.ts';
import { compactDuration } from './hikeState.ts';

const MAX_DB_ID = 2_147_483_647;

// A hike id from the URL: a positive integer the database can hold, otherwise null.
export function parseHikeId(raw: string | undefined): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return id <= MAX_DB_ID ? id : null;
}

// MH-25: the time since the expected return, counted from the real instant the API sends, so it
// is right wherever the warden is and across a DST switch.
export function overdueDuration(expectedReturnAt: string, now: Date): string {
  const minutes = Math.max(
    0,
    Math.floor((now.getTime() - new Date(expectedReturnAt).getTime()) / 60_000),
  );
  return `${compactDuration(minutes)} overdue`;
}

export function memberDisplayName(member: HikePartyMember): string {
  return `${member.firstName} ${member.lastName}`;
}

const formatLocalMoment = (date: string, time: string): string =>
  `${dateFull(fromIsoDate(date))}, ${time}`;

const formatCheckIn = (iso: string | null | undefined): string => {
  if (!iso) return 'No departure check-in recorded';
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dateFull(d)}, ${hh}:${mm}`;
};

// Plain-text rescue briefing for the warden to copy or pass to rescue services.
export function formatRescueSummary(hike: HikeEmergency, now: Date): string {
  const { hiker, partyMembers, partySize } = hike;
  const lines = [
    `RESCUE BRIEFING — OVERDUE HIKE (#${hike.id})`,
    `Destination: ${hike.destination}`,
    `Status: ${overdueDuration(hike.expectedReturnAt, now)}`,
    `Planned route: ${hike.route}`,
    `Passage points: ${hike.passagePoints.length > 0 ? hike.passagePoints.join(' -> ') : 'None specified'}`,
    `Departure: ${formatLocalMoment(hike.departureDate, hike.departureTime)}`,
    `Expected return: ${formatLocalMoment(hike.returnDate, hike.returnTime)}`,
    `Departure check-in: ${formatCheckIn(hike.checkedInAt)}`,
    '',
    'REGISTERING HIKER & EMERGENCY CONTACT',
    `Emergency contact: ${hiker.emergencyContact ?? 'Not provided'}`,
    `Hiker: ${hiker.fullName}`,
    `Phone: ${hiker.phone ?? 'Not provided'}`,
    `Email: ${hiker.email ?? 'Not provided'}`,
    `Notes: ${hiker.notes ?? 'None'}`,
    '',
    'PARTY DETAILS',
  ];

  if (partySize !== null) {
    lines.push(`Declared party size: ${partySize === 1 ? '1 person' : `${partySize} people`}`);
  } else {
    lines.push('Declared party size: Not specified');
  }

  lines.push(`1. ${hiker.fullName} (Registered hike) — Phone: ${hiker.phone ?? 'Not provided'}`);

  partyMembers.forEach((member, index) => {
    lines.push(
      `${index + 2}. ${memberDisplayName(member)} — Phone: ${member.phone ?? 'Phone not provided'}`,
    );
  });

  if (partySize !== null) {
    const unnamedCount = partySize - 1 - partyMembers.length;
    if (unnamedCount > 0) {
      lines.push(
        `+ ${unnamedCount} additional unnamed ${unnamedCount === 1 ? 'member' : 'members'} in party`,
      );
    }
  }

  return lines.join('\n');
}
